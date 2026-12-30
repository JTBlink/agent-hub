# Only the current account and system administrators may replace a published file.
uid=$(id -u)
os=$(uname -s)
trusted() {
    [ ! -L "$1" ] || return 1
    case "$os" in
        Darwin) meta=$(stat -f '%u:%Lp' "$1") || return 1;;
        *) meta=$(stat -c '%u:%a' "$1") || return 1;;
    esac
    owner=${meta%:*}
    [ "$owner" = "$uid" ] || [ "$owner" = 0 ] || return 1
    case "${meta#*:}" in *[2367]?|*[2367]) return 1;; esac
}
