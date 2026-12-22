export LC_ALL=C
os=$(uname -s) || exit 2
printf 'os=%s\narch=%s\n' "$os" "$(uname -m)"
uname -n 2>/dev/null | awk 'NR == 1 {print "hostname=" $0}'
case "$os" in
    Linux)
        if rows=$(ip -o addr show up scope global 2>/dev/null); then
            ips=$(printf '%s\n' "$rows" | awk '
                $3 == "inet" || $3 == "inet6" {
                    split($4, addr, "/"); split($2, dev, "@")
                    printf "%s@%s ", addr[1], dev[1]
                }')
        else
            ips=$(hostname -I 2>/dev/null)
        fi
        ;;
    Darwin)
        ips=$({ /usr/sbin/networksetup -listallhardwareports 2>/dev/null; /sbin/ifconfig -au; } | awk '
            /^Hardware Port:/ {kind = /Wi-Fi|AirPort/ ? "wifi" : /Ethernet|LAN/ ? "wired" : ""; next}
            /^Device:/ {port[$2] = kind; next}
            /^[^[:space:]]+: flags=/ {dev = $1; sub(/:$/, "", dev)}
            $1 == "inet" || $1 == "inet6" {
                printf "%s@%s ", $2, (port[dev] ? port[dev] : dev)
            }')
        ;;
    *) exit 3 ;;
esac
printf 'ips=%s\n' "$ips"
