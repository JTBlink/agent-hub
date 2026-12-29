# The public sync UUID links a machine to its Git registration, never by name.
case "$os" in
    Darwin) data="$HOME/Library/Application Support" ;;
    Linux) data="${XDG_DATA_HOME:-$HOME/.local/share}" ;;
esac
device_file="${AGENT_HUB_AUTOMATION_HOME:-$data/__APP_ID__/automations}/device-id"
if [ -f "$device_file" ] && [ ! -L "$device_file" ] && [ -r "$device_file" ]; then
    # Preserve a trailing newline so a malformed 37-byte record cannot match.
    device_id=$(head -c 37 "$device_file" 2>/dev/null; printf .)
    device_id=${device_id%.}
    case "$device_id" in
        *[!0-9a-f-]*) ;;
        *) [ "${#device_id}" -eq 36 ] && printf 'automation_device=%s\n' "$device_id" ;;
    esac
fi
case "$os" in
    Linux)
        awk '/^cpu / { total=0; for(i=2;i<=9;i++) total+=$i; printf "total=%.0f\nidle=%.0f\n",total,$5+$6; exit }' /proc/stat
        getconf _NPROCESSORS_ONLN 2>/dev/null | awk '/^[1-9][0-9]*$/ {print "cpu_logical=" $1}'
        lscpu --parse=SOCKET,CORE 2>/dev/null | awk -F, '
            /^#/ { next }
            $1 ~ /^[0-9]+$/ && $2 ~ /^[0-9]+$/ { if (!($0 in cores)) count++; cores[$0]=1; next }
            NF { incomplete=1 }
            END { if (count && !incomplete) print "cpu_physical=" count }'
        awk '/^MemTotal:/ { total=$2 } /^MemAvailable:/ { available=$2; found=1 } END { if (found && total>=available) printf "memory_available=%.0f\nmemory_total=%.0f\n",available*1024,total*1024 }' /proc/meminfo
        ;;
    Darwin)
        sysctl -n hw.logicalcpu 2>/dev/null | awk '/^[1-9][0-9]*$/ {print "cpu_logical=" $1}'
        sysctl -n hw.physicalcpu 2>/dev/null | awk '/^[1-9][0-9]*$/ {print "cpu_physical=" $1}'
        sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null | awk '{print "memory_pressure=" $1}'
        sysctl -n hw.memsize | awk '{print "memory_total=" $1}'
        vm_stat | awk '
            /page size of/ { size=$8 }
            /Pages free:/ { free=$3 }
            /Pages inactive:/ { inactive=$3 }
            END {
                if(size>0) printf "memory_available=%.0f\n", (free+inactive)*size
            }'
        top -l 2 -s 1 -n 0 | awk '/^CPU usage:/ { sub(/%/, "", $7); idle=$7; observations++ } END { if(observations>1) printf "cpu=%.2f\n", 100-idle }'
        ;;
    *) exit 3 ;;
esac
