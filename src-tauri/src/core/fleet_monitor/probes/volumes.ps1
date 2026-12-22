# Directory mount points are valid volumes. SUBST aliases are not volumes.
$rows = @()
try {
    $volumes = @(Get-CimInstance Win32_Volume -Filter 'DriveType=3 OR DriveType=2' -ErrorAction Stop |
        Where-Object { $_.Name -match '^[A-Za-z]:\\' -and $_.Capacity -gt 0 } |
        Sort-Object Name)
} catch { $volumes = @() }
if ($volumes.Count -eq 0) {
    $aliases = @{}
    try {
        & "$env:SystemRoot\System32\subst.exe" | ForEach-Object {
            if ($_ -match '^([A-Za-z]:)') { $aliases[$Matches[1]] = $true }
        }
    } catch { }
    $volumes = [System.IO.DriveInfo]::GetDrives() | Where-Object {
        $_.DriveType -in @('Fixed', 'Removable') -and $_.IsReady -and -not $aliases.ContainsKey($_.Name.TrimEnd('\'))
    }
}
foreach ($volume in $volumes) {
    try {
        $name = $volume.Name.TrimEnd('\')
        if ($name.Length -eq 2) {
            $drive = [System.IO.DriveInfo]::new($volume.Name)
            $total = $drive.TotalSize.ToString($culture)
            $available = $drive.AvailableFreeSpace.ToString($culture)
        } else {
            $total = $volume.Capacity.ToString($culture)
            $available = $volume.FreeSpace.ToString($culture)
        }
        if ($name -eq $os.SystemDrive) {
            'disk_total=' + $total
            'disk_available=' + $available
        }
        if ($rows.Count -lt 64) {
            $rows += 'volume=' + $total + ' ' + $available + ' ' + $name.Replace('%', '%25')
        }
    } catch { continue }
}
$rows
