# File operations inside the remote process's working directory.
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
$utf8 = [System.Text.UTF8Encoding]::new($false, $true)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$root = (Get-Location).ProviderPath
$limit = 1MB

function Workspace-Path([string]$relative) {
    $path = $root
    if ($relative) {
        foreach ($part in $relative.Split('/')) {
            if ($part -in @("", ".", "..", ".git") -or $part -match '[:\\]') {
                throw "Use a path within the remote workspace"
            }
            $path = Join-Path $path $part
            $item = Get-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue
            if ($item -and ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
                throw "Links outside the remote workspace cannot be opened"
            }
        }
    }
    return $path
}

function Read-Bytes([string]$path) {
    $file = Get-Item -LiteralPath $path -Force
    if ($file.PSIsContainer) { throw "Only regular remote files can be opened" }
    if ($file.Length -gt $limit) { throw "This remote operation supports files up to 1 MiB" }
    $bytes = [IO.File]::ReadAllBytes($path)
    if ($bytes.Length -gt $limit) { throw "This remote operation supports files up to 1 MiB" }
    return ,$bytes
}

function Revision([byte[]]$bytes) {
    $sha = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace("-", "").ToLowerInvariant() }
    finally { $sha.Dispose() }
}

function Save-Bytes([string]$path, [byte[]]$bytes, [AllowNull()][string]$expected) {
    if ($bytes.Length -gt $limit) { throw "This remote operation supports files up to 1 MiB" }
    $staged = Join-Path ([IO.Path]::GetDirectoryName($path)) (".agenthub-" + [Guid]::NewGuid().ToString("N"))
    try {
        [IO.File]::WriteAllBytes($staged, $bytes)
        $path = Workspace-Path $request.path
        if ($expected) {
            if ((Revision (Read-Bytes $path)) -ne $expected) {
                throw "The remote file changed. Reopen it before saving."
            }
            [IO.File]::Replace($staged, $path, $null)
        } else {
            [IO.File]::Move($staged, $path)
        }
    } finally {
        if ([IO.File]::Exists($staged)) { [IO.File]::Delete($staged) }
    }
    return @{ revision = (Revision $bytes) }
}

try {
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $path = Workspace-Path $request.path
    switch ($request.action) {
        "list" {
            $items = @(Get-ChildItem -LiteralPath $path -Force |
                Where-Object { $_.Name -ne ".git" -and -not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) } |
                Select-Object -First 501)
            $entries = @($items | Select-Object -First 500 | Sort-Object @{Expression = "PSIsContainer"; Descending = $true}, Name |
                ForEach-Object { @{ name = $_.Name; directory = $_.PSIsContainer } })
            $result = @{ entries = $entries; truncated = ($items.Count -gt 500); root = $root }
        }
        "read" {
            $bytes = Read-Bytes $path
            try { $content = if ($bytes -contains 0) { $null } else { $utf8.GetString($bytes) } }
            catch { $content = $null }
            $result = @{ content = $content; revision = (Revision $bytes) }
        }
        "download" { $result = @{ data = [Convert]::ToBase64String((Read-Bytes $path)) } }
        "save" { $result = Save-Bytes $path ($utf8.GetBytes($request.content)) $request.revision }
        "upload" { $result = Save-Bytes $path ([Convert]::FromBase64String($request.data)) $null }
        "mkdir" {
            if (Test-Path -LiteralPath $path) { throw "An entry with that name already exists" }
            [void][IO.Directory]::CreateDirectory($path)
            $result = $null
        }
        default { throw "Unsupported remote file operation" }
    }
    [Console]::WriteLine((ConvertTo-Json -InputObject $result -Compress -Depth 5))
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
}
