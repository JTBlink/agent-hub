use anyhow::{anyhow, ensure, Result};
use std::path::{Path, PathBuf};

fn clipboard() -> gtk::Clipboard {
    gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD)
}

pub(super) fn set_files(paths: &[PathBuf; 2]) -> Result<()> {
    let uris = paths
        .iter()
        .map(|path| {
            tauri::Url::from_file_path(path)
                .map(|uri| uri.to_string())
                .map_err(|()| anyhow!("Invalid clipboard fixture path: {}", path.display()))
        })
        .collect::<Result<Vec<_>>>()?;
    let target = gtk::TargetEntry::new("text/uri-list", gtk::TargetFlags::empty(), 0);
    ensure!(
        clipboard().set_with_data(&[target], move |_, data, _| {
            let uris: Vec<&str> = uris.iter().map(String::as_str).collect();
            data.set_uris(&uris);
        }),
        "Could not publish GTK file clipboard fixture"
    );
    Ok(())
}

pub(super) fn set_text(path: &Path) -> Result<()> {
    clipboard().set_text(&path.to_string_lossy());
    Ok(())
}

pub(super) fn clear() -> Result<()> {
    clipboard().clear();
    Ok(())
}
