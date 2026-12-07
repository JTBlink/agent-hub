$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$os = Get-CimInstance Win32_OperatingSystem
'os=Windows'
'arch=' + $env:PROCESSOR_ARCHITECTURE
'memory_total=' + ([long]$os.TotalVisibleMemorySize * 1024).ToString($culture)
'memory_available=' + ([long]$os.FreePhysicalMemory * 1024).ToString($culture)
$volume = [System.IO.DriveInfo]::new($os.SystemDrive + '\')
'disk_total=' + $volume.TotalSize.ToString($culture)
'disk_used=' + ($volume.TotalSize - $volume.TotalFreeSpace).ToString($culture)
$cpu = Get-CimInstance Win32_PerfRawData_PerfOS_Processor -Filter "Name='_Total'" -ErrorAction SilentlyContinue
if ($cpu) {
    'total=' + $cpu.TimeStamp_Sys100NS.ToString($culture)
    'idle=' + $cpu.PercentProcessorTime.ToString($culture)
}
