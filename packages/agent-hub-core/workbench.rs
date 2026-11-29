//! Configuration and assets for the precompiled GitLab and Herdr workbench.

use std::fs;
use std::io::{Error, ErrorKind, Result};
use std::path::Path;

use serde_json::Value;
use sha2::{Digest, Sha256};

pub const VERSION: &str = env!("CARGO_PKG_VERSION");

/// Embed product settings into a precompiled workbench under Cargo's OUT_DIR.
/// The returned hash must also be passed to the desktop and CLI identity.
pub fn prepare(
    output: &Path,
    product: &[u8],
    preset: &[u8],
    icons: &Path,
    version: &str,
) -> Result<String> {
    let product: Value = serde_json::from_slice(product)?;
    let preset: Value = serde_json::from_slice(preset)?;
    let preset = preset
        .as_object()
        .ok_or_else(|| invalid("Invalid product preset"))?;
    let mut features: Vec<_> = product["features"]
        .as_array()
        .ok_or_else(|| invalid("Missing product features"))?
        .iter()
        .map(|item| {
            item.as_str()
                .ok_or_else(|| invalid("Invalid product feature"))
        })
        .collect::<Result<_>>()?;
    features.sort_unstable();
    if features != ["gitlab", "herdr"] {
        return Err(invalid(
            "This SDK workbench requires the gitlab and herdr features",
        ));
    }

    fs::create_dir_all(output)?;
    tar::Archive::new(flate2::read::GzDecoder::new(
        &include_bytes!("../workbench.tar.gz")[..],
    ))
    .unpack(output)?;
    let path = output.join("product-config.json");
    let mut config: Value = serde_json::from_slice(&fs::read(&path)?)?;
    for field in ["id", "dataId", "productName"] {
        config[field] = product[field]
            .as_str()
            .filter(|value| !value.is_empty())
            .ok_or_else(|| invalid("Missing product identity field"))?
            .into();
    }
    config["version"] = version.into();
    for (field, value) in preset {
        if !["sidebar", "layout", "appearance", "shortcuts"].contains(&field.as_str()) {
            return Err(invalid("Invalid workbench preset field"));
        }
        let section = value
            .as_object()
            .ok_or_else(|| invalid("Invalid workbench preset section"))?;
        let base = config[field]
            .as_object_mut()
            .ok_or_else(|| invalid("Invalid SDK workbench defaults"))?;
        base.extend(section.clone());
    }
    config
        .as_object_mut()
        .expect("workspace configuration object")
        .remove("hash");
    let hash = format!("{:x}", Sha256::digest(serde_json::to_vec(&config)?));
    config["hash"] = hash.clone().into();
    fs::write(path, serde_json::to_vec(&config)?)?;
    for (target, source) in [
        ("app-icon.svg", "app-icon.svg"),
        ("app-mark.svg", "app-icon.svg"),
        ("32x32.png", "32x32.png"),
        ("128x128.png", "128x128.png"),
    ] {
        fs::copy(icons.join(source), output.join("icons").join(target))?;
    }
    Ok(hash)
}

fn invalid(message: &str) -> Error {
    Error::new(ErrorKind::InvalidData, message)
}
