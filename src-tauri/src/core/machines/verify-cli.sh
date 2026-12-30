set -eu
export LC_ALL=C
p=$1
d=${p%/*}
[ -x "$p" ] || exit 2
for f in "$p" "$d/.version" "$d/.build-info.json"; do
    [ -f "$f" ] && [ ! -L "$f" ] || exit 2
    trusted "$f" || exit 2
done
dir=$d
while [ -n "$dir" ]; do
    trusted "$dir" || exit 2
    [ "$dir" != "$HOME" ] || break
    dir=${dir%/*}
done
[ "$(wc -c < "$d/.version")" -le 128 ] && [ "$(wc -c < "$d/.build-info.json")" -le 16384 ] || exit 2
printf '%s\n' "$(cat "$d/.version")"
cat "$d/.build-info.json"
