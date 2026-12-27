use super::*;

#[test]
fn distinguishes_empty_slots_from_missing_info() {
    let data = parse(
        "slots\t4\nram\tA1\t16 GB\tDDR5\t5200 MT/s\tHynix\tABC\nram\tA2\tempty\nram\tB1\tUnknown\n",
    )
    .unwrap();
    assert_eq!(data.slots, Some(4));
    assert_eq!(data.modules[0].part, "ABC");
    assert!(data.modules[1].empty);
    assert!(!data.modules[2].empty);
    assert!(parse("slots\t0").is_err());
}

#[cfg(unix)]
#[test]
fn linux_udev_reports_modules_and_explicit_empty_slots_without_root() {
    let script = format!(
        r#"uname() {{ echo Linux; }}
udevadm() {{ printf '%s\n' MEMORY_DEVICE_0_SIZE=17179869184 MEMORY_DEVICE_0_MANUFACTURER=Kingston MEMORY_DEVICE_0_SPEED_MTS=5600 MEMORY_DEVICE_0_CONFIGURED_SPEED_MTS=4400 MEMORY_DEVICE_1_PRESENT=0 MEMORY_DEVICE_1_LOCATOR=DIMM2 MEMORY_DEVICE_2_LOCATOR=DIMM3 MEMORY_ARRAY_NUM_DEVICES=3; }}
dmidecode() {{ exit 1; }}
{POSIX}"#
    );
    let output = std::process::Command::new("sh")
        .args(["-c", &script])
        .output()
        .unwrap();
    let data = parse(std::str::from_utf8(&output.stdout).unwrap()).unwrap();
    assert_eq!(data.slots, Some(3));
    assert_eq!(data.modules[0].manufacturer, "Kingston");
    assert_eq!(data.modules[0].speed, "4400 MT/s");
    assert_eq!(data.modules[0].size, "16 GiB");
    assert_eq!(data.modules[1].locator, "DIMM2");
    assert!(data.modules[1].empty);
    assert!(!data.modules[2].empty);
}
