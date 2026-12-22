use super::*;

#[test]
fn reads_multiple_mounts_without_conflating_equal_sizes_or_losing_spaces() {
    let disks =
        parse(b"cpu=35\nvolume=100 80 /\nvolume=100 20 /Volumes/Work Files\nvolume=100 0 D:\r\n");
    assert_eq!(disks.len(), 3);
    assert_eq!(disks[0].available_bytes, 80);
    assert_eq!(disks[1].mount, "/Volumes/Work Files");
    assert_eq!(disks[1].total_bytes, 100);
    assert_eq!(disks[2].mount, "D:");
    assert_eq!(disks[2].available_bytes, 0);
}

#[test]
fn ignores_invalid_and_duplicate_rows_and_bounds_mounts() {
    let mut input=b"volume=0 0 E:\nvolume=20 21 /bad\nvolume=30 3 /ok\nvolume=80 4 /ok\nvolume=20 5 bad\tlabel\nvolume=20 5 bad\xff\n".to_vec();
    assert_eq!(parse(&input).len(), 1);
    for i in 0..100 {
        input.extend_from_slice(format!("volume=100 50 /data{i}\n").as_bytes());
    }
    assert_eq!(parse(&input).len(), 64);
}

#[cfg(unix)]
#[test]
fn macos_probe_keeps_the_data_volume_and_external_mounts_only() {
    let output = std::process::Command::new("sh")
        .args([
            "-c",
            &format!(
                r#"
uname() {{ echo Darwin; }}
df() {{ cat <<'END'
Filesystem 1024-blocks Used Available Capacity Mounted on
/dev/disk3s1s1 1000 10 450 3% /
/dev/disk3s5 1000 500 450 53% /System/Volumes/Data
/dev/disk3s6 1000 80 450 16% /System/Volumes/VM
/dev/disk8s1 400 32 368 8% /Volumes/Work Data
/dev/disk9s1 900 889 11 98% /private/var/run/simulator
END
}}
{}"#,
                POSIX.replace("[ -d /System/Volumes/Data ]", "true")
            ),
        ])
        .output()
        .unwrap();
    let disks = parse(&output.stdout);
    assert_eq!(disks.len(), 2);
    assert_eq!(disks[0].mount, "/");
    assert_eq!(disks[0].available_bytes, 450 * 1024);
    assert_eq!(disks[1].mount, "/Volumes/Work Data");
}

#[cfg(unix)]
#[test]
fn linux_probe_deduplicates_bind_mounts_and_ignores_pseudo_filesystems() {
    let output = std::process::Command::new("sh")
        .args([
            "-c",
            &format!(
                r#"
uname() {{ echo Linux; }}
df() {{ cat <<'END'
Filesystem 1024-blocks Used Available Capacity Mounted on
/dev/sda1 1000 200 800 20% /
/dev/sda2 500 200 300 40% /data
/dev/sda2 500 200 300 40% /backup
/dev/sda3 1000 200 800 20% /more
/dev/loop1 40 40 0 100% /snap/example
tmpfs 123 1 122 1% /tmp
END
}}
{POSIX}"#
            ),
        ])
        .output()
        .unwrap();
    let disks = parse(&output.stdout);
    assert_eq!(
        disks
            .iter()
            .map(|disk| disk.mount.as_str())
            .collect::<Vec<_>>(),
        ["/", "/data", "/more"]
    );
}

#[test]
fn mount_encoding_preserves_unicode_and_isolates_non_utf8_names() {
    let disks = parse(b"volume=50 20 /bad%FF\nvolume=80 5 /%E5%B7%A5%E4%BD%9C%25\n");
    assert_eq!(disks.len(), 1);
    assert_eq!(disks[0].mount, "/工作%");
}
