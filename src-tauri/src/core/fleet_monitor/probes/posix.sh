export LC_ALL=C
os=$(uname -s) || exit 2
printf 'os=%s\narch=%s\n' "$os" "$(uname -m)"
case "$os" in
    Linux)
        awk '/^cpu / { total=0; for(i=2;i<=9;i++) total+=$i; printf "total=%.0f\nidle=%.0f\n",total,$5+$6; exit }' /proc/stat
        awk '/^MemTotal:/ { total=$2 } /^MemAvailable:/ { available=$2; found=1 } END { if (found && total>=available) printf "memory_used=%.0f\nmemory_total=%.0f\n",(total-available)*1024,total*1024 }' /proc/meminfo
        ;;
    Darwin)
        sysctl -n kern.memorystatus_vm_pressure_level 2>/dev/null | awk '{print "memory_pressure=" $1}'
        sysctl -n hw.memsize | awk '{print "memory_total=" $1}'
        vm_stat | awk '
            /page size of/ { size=$8 }
            /Pages free:/ { free=$3 }
            /Pages inactive:/ { inactive=$3 }
            /Pages speculative:/ { speculative=$3 }
            END {
                if(size>0) printf "memory_available=%.0f\n", (free+inactive+speculative)*size
            }'
        top -l 2 -s 1 -n 0 | awk '/^CPU usage:/ { sub(/%/, "", $7); idle=$7; observations++ } END { if(observations>1) printf "cpu=%.2f\n", 100-idle }'
        ;;
    *) exit 3 ;;
esac
df -Pk / | awk 'NR==2 {printf "disk_used=%.0f\ndisk_total=%.0f\n",$3*1024,$2*1024}'
