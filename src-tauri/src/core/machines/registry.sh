# Read only registration documents. No commands from the files are evaluated.
set -eu
export LC_ALL=C
encode() { base64 | tr -d '\r\n'; }
printf 'posix %s %s\n' "$(printf %s "$HOME" | encode)" "${AGENT_HUB_AUTOMATION_HOME:+override}"
dir="$HOME/@DIRECTORY@"
for d in "$HOME/.agent-hub" "$HOME/.agent-hub/runtime" "$dir"; do
    [ ! -L "$d" ] || exit 2
    [ -e "$d" ] || exit 0
    trusted "$d" && [ -d "$d" ] && [ -r "$d" ] && [ -x "$d" ] || exit 2
done
count=0
total=0
for f in "$dir"/*.json; do
    [ -e "$f" ] || continue
    count=$((count + 1))
    [ "$count" -le 32 ] || exit 2
    name=${f##*/}
    case "$name" in *[!a-z0-9.-]*) echo invalid; continue;; esac
    if ! trusted "$f" || [ ! -f "$f" ] || [ ! -r "$f" ]; then echo invalid; continue; fi
    size=$(wc -c < "$f")
    if [ "$size" -gt 16384 ]; then echo invalid; continue; fi
    total=$((total + size))
    [ "$total" -le 131072 ] || exit 2
    printf '%s ' "${name%.json}"
    head -c 16384 "$f" | encode
    printf '\n'
done
