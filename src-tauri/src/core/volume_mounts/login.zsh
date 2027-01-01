# Static program embedded in the local LaunchAgent. Only UUIDs are read from Git.
emulate -L zsh
umask 077
readonly config="$1" logfile="$2"
[[ -f "$config" && ! -L "$config" && ! -L "${config:h}" && ! -e "${config:h:h}/backup-publication.json" ]] || exit 0
[[ $(/usr/bin/stat -f %z "$config") -le 16384 ]] || exit 1
readonly data="$(<"$config")"
field() { /usr/bin/plutil -extract "$1" raw -expect "$2" -o - - <<< "$data" 2>/dev/null; }
[[ $(field schema_version integer) == 1 ]] || exit 1
count=$(field volumes array) || exit 1
(( count <= 32 )) || exit 1
typeset -a pending
readonly format='^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$'
for ((i=0; i<count; ++i)); do
    id=$(field "volumes.$i.uuid" string) || exit 1
    [[ "$id" =~ $format ]] || exit 1
    pending+=("$id")
done
check_volume() {
    local info
    info=$(/usr/sbin/diskutil info -plist "$1" 2>/dev/null) || return 1
    [[ $(/usr/bin/plutil -extract VolumeUUID raw -o - - <<< "$info") == "$1" ]] || return 1
    [[ $(/usr/bin/plutil -extract Internal raw -expect bool -o - - <<< "$info") == false ]] || return 1
    [[ -n $(/usr/bin/plutil -extract MountPoint raw -o - - <<< "$info" 2>/dev/null) ]] && return 0
    [[ "$2" == mount ]] || return 1
    /usr/sbin/diskutil mount "$1" >/dev/null 2>&1
    check_volume "$1" verify
}
integer deadline=$((SECONDS + 70))
while (( ${#pending} )); do
    for id in "${pending[@]}"; do
        if check_volume "$id" mount; then
            pending=( "${(@)pending:#$id}" )
        fi
    done
    (( ${#pending} )) || break
    integer remaining=$((deadline - SECONDS))
    (( remaining > 0 )) || break
    /bin/sleep $((remaining < 5 ? remaining : 5))
done
[[ -L "$logfile" ]] || print -r -- "$(/bin/date '+%F %T') ready=$((count - ${#pending})) total=$count" >> "$logfile"
