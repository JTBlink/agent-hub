//! Keep local scheduler data portable, but pass absolute paths to native APIs.
use serde::{Deserialize, Deserializer, Serialize, Serializer};
use std::path::Path;

pub(super) fn portable(value: &str) -> String {
    if cfg!(unix) {
        if let Some(home) = dirs::home_dir().filter(|p| p.parent().is_some()) {
            if let Ok(relative) = Path::new(value).strip_prefix(home) {
                if relative
                    .components()
                    .any(|part| part == std::path::Component::ParentDir)
                {
                    return value.into();
                }
                return format!("~/{}", relative.to_string_lossy());
            }
        }
    }
    value.to_owned()
}

pub(super) fn expand(value: &str) -> Result<String, String> {
    if let Some(relative) = value.strip_prefix("~/") {
        if Path::new(relative).is_absolute()
            || Path::new(relative)
                .components()
                .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err("Invalid home-relative task path".into());
        }
        let home = dirs::home_dir().ok_or("Cannot resolve task home")?;
        return Ok(if relative.is_empty() {
            home
        } else {
            home.join(relative)
        }
        .to_string_lossy()
        .into_owned());
    }
    Ok(value.into())
}

pub(super) fn serialize<S: Serializer>(path: &str, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_str(&portable(path))
}
pub(super) fn deserialize<'de, D: Deserializer<'de>>(deserializer: D) -> Result<String, D::Error> {
    expand(&String::deserialize(deserializer)?).map_err(serde::de::Error::custom)
}
pub(super) mod optional {
    use super::*;
    pub(in crate::core::automation) fn serialize<S: Serializer>(
        path: &Option<String>,
        serializer: S,
    ) -> Result<S::Ok, S::Error> {
        path.as_deref().map(portable).serialize(serializer)
    }
    pub(in crate::core::automation) fn deserialize<'de, D: Deserializer<'de>>(
        deserializer: D,
    ) -> Result<Option<String>, D::Error> {
        Option::<String>::deserialize(deserializer)?
            .as_deref()
            .map(expand)
            .transpose()
            .map_err(serde::de::Error::custom)
    }
}
