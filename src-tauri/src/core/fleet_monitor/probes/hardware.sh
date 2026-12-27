export LC_ALL=C
if [ "$(uname -s)" = Darwin ]; then
    printf 'os\tmacOS %s\n' "$(sw_vers -productVersion)"
    printf 'cpu\t%s\n' "$(sysctl -n machdep.cpu.brand_string)"
    system_profiler SPHardwareDataType SPMemoryDataType SPDisplaysDataType SPNVMeDataType SPSerialATADataType 2>/dev/null |
    awk -F ': ' '
    function memory() {
        if (size) print "ram",slot,size,type,speed,maker,part
        slot=size=type=speed=maker=part=""
    }
    BEGIN { OFS="\t" }
    /^[^ ]/ {memory(); section=$0; next}
    {sub(/^ +/,"",$1)}
    $1=="Model Name" {model=$2}
    $1=="Model Identifier" {print "system","Apple " model " · " $2}
    $1=="Model" {print "disk",$2}
    $1=="Chipset Model" {gpu=$2; next}
    $1=="Vendor" && gpu {print "gpu",(index(gpu,"Apple ")==1 ? gpu : $2 " · " gpu); gpu=""}
    section=="Memory:" {
        if (NF==1 && $1 ~ /:$/) {memory();slot=substr($1,1,length($1)-1)}
        if ($1=="Memory" || $1=="Size") size=($2=="Empty" ? "empty" : $2)
        if ($1=="Speed") speed=$2
        if ($1=="Type") type=$2
        if ($1=="Manufacturer") maker=$2
        if ($1=="Part Number") part=$2
    }
    END {memory();if(gpu) print "gpu",gpu}'
    exit
fi

printf 'system\t%s %s\n' "$(cat /sys/class/dmi/id/sys_vendor 2>/dev/null)" "$(cat /sys/class/dmi/id/product_name 2>/dev/null)"
awk '/^PRETTY_NAME=/ {sub(/^PRETTY_NAME="?/,"");sub(/"$/,"");print "os\t" $0}' /etc/os-release 2>/dev/null
awk -F ': ' '/^(model name|Hardware|Processor)[[:space:]]*:/ {print "cpu\t" $2;exit}' /proc/cpuinfo
lspci 2>/dev/null | awk '/VGA compatible controller:|3D controller:|Display controller:/ {sub(/^.*controller: /,"");print "gpu\t" $0}'
lsblk -dn -o TYPE,VENDOR,MODEL,SIZE 2>/dev/null | awk '$1=="disk" {$1="";$1=$1;print "disk\t" $0}'
# systemd caches SMBIOS properties even when raw DMI tables require root.
if udevadm info -q property -p /sys/devices/virtual/dmi/id 2>/dev/null | awk '
BEGIN { OFS="\t" }
/^MEMORY_ARRAY_NUM_DEVICES=/ {split($0,a,"="); count=a[2]+0}
/^MEMORY_DEVICE_[0-9]+_/ {
    split($0,a,"_")
    key=substr($0,length("MEMORY_DEVICE_" a[3] "_")+1)
    field=substr(key,1,index(key,"=")-1)
    value=substr(key,index(key,"=")+1)
    device[a[3],field]=value
    if (field=="SIZE" || field=="PRESENT") found=1
}
END {
    if (!found || count<1 || count>512) exit 1
    print "slots",count
    for (i=0;i<count;i++) {
        bytes=device[i,"SIZE"]+0
        size=bytes>0 ? (bytes/1073741824 " GiB") : ""
        if (!bytes && device[i,"PRESENT"]=="0") size="empty"
        rate=device[i,"CONFIGURED_SPEED_MTS"]+0
        if (!rate) rate=device[i,"SPEED_MTS"]+0
        print "ram",device[i,"LOCATOR"],size,device[i,"TYPE"],(rate ? rate " MT/s" : ""),device[i,"MANUFACTURER"],device[i,"PART_NUMBER"]
    }
}'; then
    exit 0
fi
dmidecode -t 17 2>/dev/null | awk -F ': ' '
function emit() {
    if (device) {
        print "ram",slot,size,type,(configured && configured!="Unknown" ? configured : speed),maker,part
        count++
    }
    slot=size=type=speed=maker=part=configured=""
    device=0
}
BEGIN { OFS="\t" }
/^Handle / {emit()}
/^Memory Device$/ {device=1}
device {
    sub(/^[ \t]+/,"",$1)
    if ($1=="Size") size=($2=="No Module Installed" ? "empty" : $2)
    if ($1=="Locator") slot=$2
    if ($1=="Type") type=$2
    if ($1=="Speed") speed=$2
    if ($1=="Configured Memory Speed" || $1=="Configured Clock Speed") configured=$2
    if ($1=="Manufacturer") maker=$2
    if ($1=="Part Number") part=$2
}
END {emit();if(count) print "slots",count}'
