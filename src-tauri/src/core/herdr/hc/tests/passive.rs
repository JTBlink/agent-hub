use super::*;
use tokio::net::UnixListener;

#[tokio::test]
async fn reads_only_from_the_socket_of_the_expected_running_session() {
    let directory = tempfile::tempdir_in("/tmp").unwrap();
    let endpoint = SessionEndpoint {
        name: "review".to_owned(),
        identity: "expected-core".to_owned(),
        socket: directory.path().join("core.sock"),
    };
    assert!(workspace_data(&endpoint, "herdr-app").await.is_err());
    assert!(!endpoint.socket.exists());

    let listener = UnixListener::bind(&endpoint.socket).unwrap();
    let serve = tokio::spawn(async move {
        let (stream, _) = listener.accept().await.unwrap();
        let mut stream = BufReader::new(stream);
        for (id, method, result) in [
            (
                0,
                "hello",
                json!({"generation": 1, "core": {"id": "expected-core"}}),
            ),
            (1, "terminal.list", json!({"terminals": []})),
            (2, "doc.get", json!({"value": {"spaces": []}})),
        ] {
            let mut line = String::new();
            stream.read_line(&mut line).await.unwrap();
            let message: Value = serde_json::from_str(&line).unwrap();
            assert_eq!(message["method"], method);
            assert_eq!(message["id"], id);
            if method == "doc.get" {
                assert_eq!(message["params"]["name"], "herdr-app");
            }
            let reply = json!({"jsonrpc": "2.0", "id": id, "result": result});
            stream
                .write_all(format!("{reply}\n").as_bytes())
                .await
                .unwrap();
        }
    });
    let (terminals, layout) = workspace_data(&endpoint, "herdr-app").await.unwrap();
    assert_eq!(terminals, json!({"terminals": []}));
    assert_eq!(layout, json!({"value": {"spaces": []}}));
    serve.await.unwrap();
}
