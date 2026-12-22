# Read only local filesystems. Keep the system volume fields for existing alerts.
export LC_ALL=C
root=/
if [ "$(uname -s)" = Darwin ] && [ -d /System/Volumes/Data ]; then
    root=/System/Volumes/Data
fi
df -klP 2>/dev/null | awk -v root="$root" -v os="$(uname -s)" '
    # A ZFS dataset is a local filesystem without a /dev/ source.
    BEGIN {
        if (os=="Linux") {
            while ((getline row < "/proc/self/mounts") > 0) {
                split(row, fields, " ")
                if (fields[3]=="zfs") dataset[fields[1]]=1
            }
            close("/proc/self/mounts")
        }
    }
    # Encode mount names before the UTF-8 command boundary. A broken name
    # must not discard the CPU, memory or remaining volumes in this sample.
    function encode(name,   i,c,result) {
        if (name !~ /[^ -~]/ && index(name,"%")==0) return name
        if (!initialized) {
            for (i=1; i<256; i++) bytes[sprintf("%c",i)]=sprintf("%%%02X",i)
            initialized=1
        }
        for (i=1; i<=length(name); i++) {
            c=substr(name,i,1)
            result=result ((c=="%" || c !~ /[ -~]/) ? bytes[c] : c)
        }
        return result
    }
    NR == 1 || $2 !~ /^[0-9]+$/ || $4 !~ /^[0-9]+$/ || $2 == 0 || $4 > $2 {next}
    {
        device=$1; total=$2*1024; available=$4*1024
        sub(/^[^[:space:]]+ +[^ ]+ +[^ ]+ +[^ ]+ +[^ ]+ +/, "")
        mount=$0
        if (mount == root) {
            printf "disk_total=%.0f\ndisk_available=%.0f\n", total, available
            primary=sprintf("volume=%.0f %.0f /",total,available)
            primary_device=device
            next
        }
        if (mount !~ /^\// || length(mount)>256 || mount=="/") next
        if (os=="Darwin" && (device !~ /^\/dev\/disk/ || mount !~ /^\/Volumes\//)) next
        if (os=="Linux" && ((device !~ /^\/dev\// && !(device in dataset)) || device ~ /^\/dev\/(loop|ram|zram)/ || mount=="/boot/efi")) next
        if (seen[device]++ || count>=63) next
        devices[++count]=device
        rows[count]=sprintf("volume=%.0f %.0f %s",total,available,encode(mount))
    }
    END {
        if (primary) print primary
        for (i=1;i<=count;i++) if (devices[i]!=primary_device) print rows[i]
    }'
