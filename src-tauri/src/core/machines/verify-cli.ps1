$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$p = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('@PROGRAM@'))
$d = Split-Path -LiteralPath $p
$v = Join-Path $d '.version'
$b = Join-Path $d '.build-info.json'
foreach ($f in @($p, $v, $b)) {
    $item = Get-Item -LiteralPath $f -Force
    if (!(Test-RegistryPath $f) -or $item.PSIsContainer -or ($item.Attributes -band [IO.FileAttributes]::ReparsePoint)) { exit 2 }
}
$parent = Get-Item -LiteralPath $d -Force
while ($parent) {
    if (!(Test-RegistryPath $parent.FullName)) { exit 2 }
    if ($parent.FullName -eq $HOME) { break }
    $parent = $parent.Parent
}
if ((Get-Item -LiteralPath $v -Force).Length -gt 128 -or (Get-Item -LiteralPath $b -Force).Length -gt 16384) { exit 2 }
[IO.File]::ReadAllText($v).Trim()
[IO.File]::ReadAllText($b)
