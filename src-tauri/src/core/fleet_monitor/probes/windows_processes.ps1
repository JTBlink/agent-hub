$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$culture = [System.Globalization.CultureInfo]::InvariantCulture
[Environment]::ProcessorCount.ToString($culture)
Get-CimInstance Win32_PerfFormattedData_PerfProc_Process |
    Where-Object { $_.IDProcess -gt 0 } |
    Sort-Object PercentProcessorTime -Descending |
    Select-Object -First 50 |
    ForEach-Object {
        '{0} {1} {2} {3}' -f $_.IDProcess.ToString($culture),
            $_.PercentProcessorTime.ToString($culture),
            [long]($_.WorkingSet / 1024),
            $_.Name
    }
