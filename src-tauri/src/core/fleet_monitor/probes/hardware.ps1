[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$ErrorActionPreference = 'SilentlyContinue'
Get-CimInstance Win32_ComputerSystem | ForEach-Object { "system`t$($_.Manufacturer) $($_.Model)" }
Get-CimInstance Win32_OperatingSystem | ForEach-Object { "os`t$($_.Caption) $($_.Version)" }
Get-CimInstance Win32_Processor | ForEach-Object { "cpu`t$($_.Manufacturer) $($_.Name)" }
Get-CimInstance Win32_VideoController | ForEach-Object { "gpu`t$($_.AdapterCompatibility) $($_.Name)" }
Get-CimInstance Win32_DiskDrive | ForEach-Object { "disk`t$($_.Manufacturer) $($_.Model) $([math]::Round($_.Size/1GB,1)) GiB" }
$total = (Get-CimInstance Win32_PhysicalMemoryArray | Where-Object Use -eq 3 | Measure-Object MemoryDevices -Sum).Sum
if ($total) { "slots`t$total" }
$types = @{20='DDR';21='DDR2';24='DDR3';26='DDR4';27='LPDDR';28='LPDDR2';29='LPDDR3';30='LPDDR4';34='DDR5';35='LPDDR5'}
Get-CimInstance Win32_PhysicalMemory | ForEach-Object {
    $rate = if ($_.ConfiguredClockSpeed) { $_.ConfiguredClockSpeed } else { $_.Speed }
    $speed = if ($rate) { "$rate MT/s" }
    $size = if ($_.Capacity) { "$($_.Capacity/1GB) GiB" }
    $slot = "$($_.DeviceLocator) $($_.BankLabel)"
    @('ram', $slot, $size, $types[[int]$_.SMBIOSMemoryType], $speed, $_.Manufacturer, $_.PartNumber) -join "`t"
}
