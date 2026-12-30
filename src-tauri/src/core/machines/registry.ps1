$ErrorActionPreference = 'Stop'
$flag = if ($env:AGENT_HUB_AUTOMATION_HOME) { 'override' } else { '' }
"windows $([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($HOME))) $flag"
$dir = $HOME
foreach ($part in '@DIRECTORY@'.Split('/')) {
    $dir = Join-Path $dir $part
    if (!(Test-Path -LiteralPath $dir)) { exit 0 }
    $item = Get-Item -LiteralPath $dir -Force
    if (!(Test-RegistryPath $dir) -or !$item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { exit 2 }
}
$total = 0
$count = 0
Get-ChildItem -LiteralPath $dir -File -Force -Filter '*.json' | ForEach-Object {
    if (++$count -gt 32) { exit 2 }
    if (!(Test-RegistryPath $_.FullName) -or $_.BaseName -cnotmatch '^[a-z][a-z0-9-]*$' -or $_.Length -gt 16384 -or ($_.Attributes -band [IO.FileAttributes]::ReparsePoint)) { 'invalid' }
    else {
        $total += $_.Length
        if ($total -gt 131072) { exit 2 }
        "$($_.BaseName) $([Convert]::ToBase64String([IO.File]::ReadAllBytes($_.FullName)))"
    }
}
