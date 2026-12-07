export LC_ALL=C
case "$(uname -s)" in
    Linux) cores=$(getconf _NPROCESSORS_ONLN) ;;
    Darwin) cores=$(sysctl -n hw.logicalcpu) ;;
    *) exit 3 ;;
esac
printf '%s\n' "${cores:-1}"
ps -axo pid=,pcpu=,rss=,comm= | sort -k2,2nr | head -n 50
