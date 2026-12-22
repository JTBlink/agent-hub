[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
'os=Windows'
'arch=' + $env:PROCESSOR_ARCHITECTURE
'hostname=' + [Environment]::MachineName
try {
    $ips = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() |
        Where-Object { $_.OperationalStatus -eq 'Up' } |
        ForEach-Object {
            $adapter = $_
            $label = $adapter.Name + ' ' + $adapter.Description
            $kind = if ($label -match 'Docker') { 'docker' }
                elseif ($label -match 'VPN|WireGuard|Tailscale|Wintun' -or $adapter.NetworkInterfaceType -in 'Tunnel','Ppp') { 'vpn' }
                elseif ($label -match 'Hyper-V|VMware|VirtualBox|vEthernet|Virtual Adapter' -and $adapter.GetIPProperties().GatewayAddresses.Count -eq 0) { 'virtual' }
                elseif ($adapter.NetworkInterfaceType -eq 'Wireless80211') { 'wifi' }
                elseif ($adapter.NetworkInterfaceType -eq 'Ethernet') { 'wired' }
                else { 'unknown' }
            $adapter.GetIPProperties().UnicastAddresses |
                ForEach-Object { $_.Address.IPAddressToString + '@' + $kind }
        }
    'ips=' + ($ips -join ' ')
} catch {
    'ips='
}
