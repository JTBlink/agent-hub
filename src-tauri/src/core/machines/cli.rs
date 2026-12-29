//! Only the read-only locator may probe multiple platforms. Dispatch the command once.
use super::{session_sources, AppError, MachineRef};
use crate::core::herdr::hc::remote_exec::Output;
use anyhow::{ensure, Result};

const POSIX: &str = r#"p="$HOME/@DIR@/bin/@CLI@"
if [ -e "$p" ] || [ -e "$HOME/@DIR@/bin/.version" ]; then
  [ -x "$p" ] && [ -s "$HOME/@DIR@/bin/.version" ] && printf '%s' "$p"
else
  command -v @CLI@
fi"#;

const WINDOWS: &str = r#"[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$p = Join-Path $HOME '@DIR@/bin/@CLI@.exe'
$v = Join-Path $HOME '@DIR@/bin/.version'
if ((Test-Path -LiteralPath $p) -or (Test-Path -LiteralPath $v)) {
  if ((Test-Path -LiteralPath $p -PathType Leaf) -and (Get-Item -LiteralPath $v -Force).Length) { $p }
} else {
  (Get-Command '@CLI@.exe' -CommandType Application -ErrorAction Stop | Select-Object -First 1).Source
}"#;

fn locator(script: &str) -> String {
    let dir = crate::product::product_home_directory(std::path::Path::new(""));
    script
        .replace("@DIR@", &dir.to_string_lossy())
        .replace("@CLI@", crate::product::cli_name())
}

#[cfg(feature = "companion-cli")]
pub(crate) fn execute(
    source: &str,
    key: &str,
    cli_path: Option<&str>,
    argv: &[&str],
    timeout: u64,
) -> Result<Output> {
    let target = super::reference(source, key).map_err(|err| match err.kind {
        crate::core::error::ErrorKind::NotFound | crate::core::error::ErrorKind::InvalidInput => {
            anyhow::anyhow!("{}", err.message)
        }
        _ => anyhow::anyhow!("无法读取机器清单，请检查连接来源"),
    })?;
    execute_on(source, target, cli_path, argv, timeout)
}

pub(crate) fn execute_on(
    source: &str,
    target: MachineRef,
    cli_path: Option<&str>,
    argv: &[&str],
    timeout: u64,
) -> Result<Output> {
    let unavailable = |_| anyhow::anyhow!("无法连接远程机器，请检查来源和 machines doctor");
    let core =
        session_sources::core(source).map_err(|_| AppError::invalid_input("无效的连接来源"))?;
    let mut client = core.remote_client().map_err(unavailable)?;
    let located;
    let path = match cli_path {
        Some(path) => path,
        None => {
            let host = client.connected(&target).map_err(unavailable)?;
            located = client
                .probe(&host, None, &locator(POSIX), &locator(WINDOWS))
                .ok()
                .and_then(|bytes| String::from_utf8(bytes).ok())
                .unwrap_or_default();
            located.trim_end_matches(['\r', '\n'])
        }
    };
    ensure!(
        !path.trim().is_empty() && !path.contains(['\r', '\n']),
        "无法定位远端 CLI，请检查远端安装或指定 --cli-path"
    );
    // HC dispatches by name. Recheck the ID and session after the locator round trip.
    let host = client.connected(&target).map_err(unavailable)?;
    let command: Vec<_> = std::iter::once(path).chain(argv.iter().copied()).collect();
    client
        .execute_in(&host, None, &command, None, timeout)
        .map_err(|_| {
            anyhow::anyhow!("无法确认远端 CLI 执行结果，请核对路径、连接和已有任务，避免重复执行")
        })
}
