try {
    $state = if ($env:AGENT_HUB_AUTOMATION_HOME) { $env:AGENT_HUB_AUTOMATION_HOME } else { "$env:LOCALAPPDATA\__APP_ID__\automations" }
    $file = Get-Item -LiteralPath "$state\device-id" -ErrorAction Stop
    if ($file.Length -eq 36 -and !($file.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        $device = [IO.File]::ReadAllText($file.FullName)
        if ($device -match '^[0-9a-f-]{36}$') { 'automation_device=' + $device }
    }
} catch {}
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$culture = [System.Globalization.CultureInfo]::InvariantCulture
$os = Get-CimInstance Win32_OperatingSystem
'memory_total=' + ([long]$os.TotalVisibleMemorySize * 1024).ToString($culture)
'memory_available=' + ([long]$os.FreePhysicalMemory * 1024).ToString($culture)
$processors = @(Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue)
if ($processors.Count -gt 0) {
    if (-not ($processors | Where-Object { -not $_.NumberOfLogicalProcessors })) {
        $logical = ($processors | Measure-Object NumberOfLogicalProcessors -Sum).Sum
        'cpu_logical=' + ([long]$logical).ToString($culture)
    }
    if (-not ($processors | Where-Object { -not $_.NumberOfCores })) {
        $physical = ($processors | Measure-Object NumberOfCores -Sum).Sum
        'cpu_physical=' + ([long]$physical).ToString($culture)
    }
}
$cpu = Get-CimInstance Win32_PerfRawData_PerfOS_Processor -Filter "Name='_Total'" -ErrorAction SilentlyContinue
if ($cpu) {
    'total=' + $cpu.TimeStamp_Sys100NS.ToString($culture)
    'idle=' + $cpu.PercentProcessorTime.ToString($culture)
}
