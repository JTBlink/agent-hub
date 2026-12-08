use super::*;

#[test]
fn opens_and_reloads_html_up_to_ten_mib() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("guide.html");
    let limit = 10 * 1024 * 1024;
    let title = "<h1>Preview guide</h1>";
    let content = format!("{title}{}", " ".repeat(limit - title.len()));
    std::fs::write(&path, &content).unwrap();
    let documents = Documents::default();
    let opened = documents.open(&path).unwrap();
    assert_eq!(opened.content, content);
    assert_eq!(documents.read(&opened.id).unwrap().content, content);

    std::fs::write(&path, format!("{content} ")).unwrap();
    for result in [documents.open(&path), documents.read(&opened.id)] {
        let error = result
            .err()
            .expect("preview should reject files over 10 MiB");
        assert!(error
            .to_string()
            .contains("File exceeds the 10 MiB preview limit"));
    }
}

#[test]
fn refuses_saving_over_a_document_changed_on_disk() {
    let directory = tempfile::tempdir().unwrap();
    let path = directory.path().join("guide.md");
    std::fs::write(&path, "original").unwrap();
    let documents = Documents::default();
    let opened = documents.open(&path).unwrap();
    std::fs::write(&path, "changed elsewhere").unwrap();
    assert!(documents
        .save(&opened.id, "draft", &opened.revision)
        .is_err());
    assert_eq!(std::fs::read_to_string(path).unwrap(), "changed elsewhere");
}

#[test]
fn resources_remain_scoped_to_the_selected_file_directory() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().join("site");
    std::fs::create_dir(&root).unwrap();
    std::fs::write(root.join("index.html"), "<img src='image.svg'>").unwrap();
    std::fs::write(root.join("image.svg"), "<svg/>").unwrap();
    std::fs::write(directory.path().join("private.txt"), "private").unwrap();
    let documents = Documents::default();
    let opened = documents.open(&root.join("index.html")).unwrap();
    assert!(documents.resource(&opened.id, "image.svg").is_ok());
    assert!(documents.resource(&opened.id, "../private.txt").is_err());
    assert!(documents.resource(&opened.id, ".env").is_err());
    documents.close(&opened.id);
    assert!(documents.resource(&opened.id, "image.svg").is_err());
}

#[cfg(unix)]
#[test]
fn rejects_visible_symlinks_to_hidden_resources() {
    let root = tempfile::tempdir().unwrap();
    std::fs::write(root.path().join("index.html"), "page").unwrap();
    std::fs::write(root.path().join(".env"), "secret").unwrap();
    std::os::unix::fs::symlink(root.path().join(".env"), root.path().join("visible.txt")).unwrap();
    let documents = Documents::default();
    let opened = documents.open(&root.path().join("index.html")).unwrap();
    assert!(documents.resource(&opened.id, "visible.txt").is_err());
}

#[test]
fn resolves_encoded_file_names_query_and_fragments_without_escaping_the_grant() {
    let root = tempfile::tempdir().unwrap();
    let nested = root.path().join("literal%20folder");
    std::fs::create_dir(&nested).unwrap();
    std::fs::write(nested.join("guide.md"), "# Guide").unwrap();
    std::fs::write(nested.join("next #.md"), "# Next").unwrap();
    let documents = Documents::default();
    let opened = documents
        .open_at(root.path(), "literal%20folder/guide.md")
        .unwrap();
    let link = documents
        .resolve_link(&opened.id, "next%20%23.md?mode=read#next%20heading")
        .unwrap();
    assert_eq!(link.relative, "literal%20folder/next #.md");
    assert_eq!(link.suffix, "?mode=read#next%20heading");
    for href in [
        "file:///private.txt",
        "javascript:alert(1)",
        "https://example.invalid/a",
        "//example.invalid/a",
        ".env",
        "%2e%2e%2fsecret.md",
    ] {
        assert!(
            documents.resolve_link(&opened.id, href).is_err(),
            "accepted {href}"
        );
    }
}

#[test]
fn opens_browser_resources_without_text_conversion_and_refuses_edits() {
    let root = tempfile::tempdir().unwrap();
    let documents = Documents::default();
    for extension in [
        "png", "svg", "pdf", "txt", "json", "xml", "mp3", "mp4", "webm",
    ] {
        let path = root.path().join(format!("sample.{extension}"));
        let bytes = [0xff, 0x00, 0x80, 0x42];
        std::fs::write(&path, bytes).unwrap();
        let doc = documents.open(&path).unwrap();
        assert_eq!(doc.kind, "resource");
        assert!(doc.content.is_empty());
        let response =
            super::super::resource_bridge::load(&documents, &doc.id, &doc.relative_path, "GET");
        assert_eq!(response.code, 200);
        assert_eq!(response.content, bytes);
        assert_ne!(response.mime, "application/octet-stream");
        assert!(documents.save(&doc.id, "overwrite", &doc.revision).is_err());
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
        std::fs::write(&path, [1, 2, 3]).unwrap();
        assert_ne!(documents.read(&doc.id).unwrap().revision, doc.revision);
        documents.close(&doc.id);
        assert_eq!(
            super::super::resource_bridge::load(&documents, &doc.id, &doc.relative_path, "GET")
                .code,
            404
        );
    }
}

#[test]
fn refuses_unknown_hidden_and_oversized_browser_resources() {
    let root = tempfile::tempdir().unwrap();
    let documents = Documents::default();
    for name in ["archive.zip", ".hidden.png"] {
        let path = root.path().join(name);
        std::fs::write(&path, "data").unwrap();
        assert!(documents.open(&path).is_err());
    }
    let large = root.path().join("large.mp4");
    std::fs::File::create(&large)
        .unwrap()
        .set_len(super::super::resource_bridge::LIMIT + 1)
        .unwrap();
    assert!(documents.open(&large).is_err());
}

#[test]
fn returns_full_source_paths_for_open_read_save_and_linked_documents() {
    let root = tempfile::tempdir().unwrap();
    let nested = root.path().join("site");
    std::fs::create_dir(&nested).unwrap();
    let path = nested.join("index.html");
    let next = nested.join("next page.html");
    std::fs::write(&path, "page").unwrap();
    std::fs::write(&next, "next").unwrap();
    let documents = Documents::default();
    let opened = documents.open_at(root.path(), "site/index.html").unwrap();
    let expected = path.canonicalize().unwrap();
    assert_eq!(opened.path, expected);
    assert_eq!(documents.read(&opened.id).unwrap().path, expected);
    assert_eq!(
        documents
            .save(&opened.id, "edited", &opened.revision)
            .unwrap()
            .path,
        expected
    );
    assert_eq!(
        documents
            .open_link(&opened.id, "next%20page.html")
            .unwrap()
            .path,
        next.canonicalize().unwrap()
    );
}

#[test]
fn previews_selected_documents_in_hidden_directories_without_exposing_other_hidden_paths() {
    let root = tempfile::tempdir().unwrap();
    let folder = root.path().join(".scratch/reports");
    std::fs::create_dir_all(folder.join("assets")).unwrap();
    std::fs::create_dir_all(root.path().join(".scratch/other")).unwrap();
    std::fs::write(folder.join("report.html"), "<img src='assets/chart.svg'>").unwrap();
    std::fs::write(folder.join("next.md"), "# Next").unwrap();
    std::fs::write(folder.join("assets/chart.svg"), "<svg/>").unwrap();
    std::fs::write(folder.join(".env"), "secret").unwrap();
    std::fs::write(root.path().join(".scratch/other/secret.txt"), "secret").unwrap();
    let documents = Documents::default();
    let opened = documents
        .open_at(root.path(), ".scratch/reports/report.html")
        .unwrap();
    for relative in [
        ".scratch/reports/report.html",
        ".scratch/reports/assets/chart.svg",
    ] {
        let response = super::super::resource_bridge::load(&documents, &opened.id, relative, "GET");
        assert_eq!(response.code, 200, "{relative}");
    }
    assert_eq!(
        documents
            .resolve_link(&opened.id, "next.md#heading")
            .unwrap()
            .relative,
        ".scratch/reports/next.md"
    );
    let linked = documents.open_link(&opened.id, "next.md").unwrap();
    assert_eq!(linked.content, "# Next");
    assert_eq!(
        documents
            .save(&opened.id, "updated", &opened.revision)
            .unwrap()
            .content,
        "updated"
    );
    for relative in [
        ".scratch/reports/.env",
        ".scratch/other/secret.txt",
        "../outside.txt",
    ] {
        assert!(
            documents.resource(&opened.id, relative).is_err(),
            "{relative}"
        );
    }
    #[cfg(unix)]
    {
        std::os::unix::fs::symlink(folder.join(".env"), folder.join("visible.txt")).unwrap();
        assert!(documents
            .resource(&opened.id, ".scratch/reports/visible.txt")
            .is_err());
    }
    documents.close(&opened.id);
    assert!(documents
        .resource(&opened.id, ".scratch/reports/report.html")
        .is_err());
}

#[test]
fn explicit_relative_paths_need_a_cli_directory_and_home_paths_share_the_gui_resolver() {
    let root = tempfile::tempdir().unwrap();
    let file = root.path().join("a guide.md");
    assert_eq!(
        resolve_explicit_path("a guide.md", Some(root.path())).unwrap(),
        file
    );
    assert!(resolve_explicit_path("a guide.md", None).is_err());
    assert_eq!(
        resolve_explicit_path(file.to_str().unwrap(), None).unwrap(),
        file
    );
    assert_eq!(
        resolve_explicit_path("~/guide.md", None).unwrap(),
        dirs::home_dir().unwrap().join("guide.md")
    );
    assert!(resolve_explicit_path("guide.md", Some(Path::new("relative"))).is_err());
}

#[test]
fn external_file_links_preserve_encoded_paths_and_page_suffixes_and_require_live_grants() {
    let directory = tempfile::tempdir().unwrap();
    let root = directory.path().join("site");
    std::fs::create_dir(&root).unwrap();
    let path = root.join("报告 #%.html");
    std::fs::write(&path, "<h1>Page</h1>").unwrap();
    std::fs::write(root.join("tool.sh"), "echo no").unwrap();
    std::fs::write(directory.path().join("outside.html"), "outside").unwrap();
    let documents = Documents::default();
    let opened = documents.open(&path).unwrap();
    let href = format!("/{}?mode=read#p12", resource_path(&opened.relative_path));
    let url = reqwest::Url::parse(&documents.file_link(&opened.id, &href).unwrap()).unwrap();
    assert_eq!(url.scheme(), "file");
    assert_eq!(
        url.to_file_path().unwrap().canonicalize().unwrap(),
        path.canonicalize().unwrap()
    );
    assert_eq!(url.query(), Some("mode=read"));
    assert_eq!(url.fragment(), Some("p12"));
    for href in [
        "../outside.html",
        ".env",
        "https://example.invalid/page.html",
        "file:///outside.html",
        "tool.sh",
    ] {
        assert!(
            documents.file_link(&opened.id, href).is_err(),
            "accepted {href}"
        );
    }
    documents.close(&opened.id);
    assert!(documents.file_link(&opened.id, &href).is_err());
}
