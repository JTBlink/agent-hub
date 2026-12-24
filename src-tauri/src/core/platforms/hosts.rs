//! CLI-owned authenticated host metadata shared by accounts and repository discovery.
use crate::core::{cli_process, task_browser::Provider, tool_detection};
use std::{
    collections::{HashMap, HashSet},
    sync::{Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};
type HostCache = HashMap<String, (Instant, Arc<OnceLock<HashSet<String>>>)>;
static HOSTS: OnceLock<Mutex<HostCache>> = OnceLock::new();
fn host_cache() -> &'static Mutex<HostCache> {
    HOSTS.get_or_init(|| Mutex::new(HashMap::new()))
}

pub(crate) fn refresh_hosts() {
    let mut cache = host_cache().lock().unwrap_or_else(|e| e.into_inner());
    cache.clear();
}

pub(crate) fn status_hosts(text: &str) -> HashSet<String> {
    // Only retain hostnames, never account names or the rest of auth status.
    text.lines()
        .filter_map(|line| {
            let lower = line.to_ascii_lowercase();
            let host = lower
                .split_once("logged in to ")?
                .1
                .split_whitespace()
                .next()?;
            let host = host.trim_end_matches(':');
            (!host.is_empty()
                && host
                    .bytes()
                    .all(|c| c.is_ascii_alphanumeric() || b".-:".contains(&c)))
            .then(|| host.to_owned())
        })
        .collect()
}

pub(crate) fn known_hosts(program: &str, default_host: &str) -> HashSet<String> {
    if (program == "gh" && !Provider::Github.enabled())
        || (program == "glab" && !Provider::Gitlab.enabled())
    {
        return HashSet::new();
    }
    let mut hosts = cli_hosts(program);
    hosts.insert(default_host.into());
    hosts
}

/// Check only GitLab hosts supplied by registered task repositories. A slow
/// instance elsewhere in glab's configuration cannot hide their identities.
pub(crate) fn known_task_gitlab_hosts(requested: &HashSet<String>) -> HashSet<String> {
    if !Provider::Gitlab.enabled() {
        return HashSet::new();
    }
    let mut hosts = HashSet::from(["gitlab.com".into()]);
    let candidates: Vec<_> = requested
        .iter()
        .filter(|host| super::cli::validate_host(host).is_ok())
        .collect();
    for batch in candidates.chunks(4) {
        std::thread::scope(|scope| {
            let probes: Vec<_> = batch
                .iter()
                .map(|&host| (host, scope.spawn(move || probe_hosts("glab", Some(host)))))
                .collect();
            for (host, probe) in probes {
                if probe.join().is_ok_and(|found| found.contains(host)) {
                    hosts.insert(host.clone());
                }
            }
        });
    }
    hosts
}

/// Only hosts confirmed by the CLI. The default login option is added by known_hosts.
pub(super) fn cli_hosts(program: &str) -> HashSet<String> {
    probe_hosts(program, None)
}

fn probe_hosts(program: &str, host: Option<&str>) -> HashSet<String> {
    let launcher = local_launcher(program);
    let cache_key = format!(
        "{program}:{host:?}:{}",
        serde_json::to_string(&launcher).unwrap_or_default()
    );
    // A refresh drops the cell from the map, so an older in-flight probe
    // cannot overwrite a newer result. Run the CLI outside the cache lock.
    let cell = {
        let mut cache = host_cache().lock().unwrap_or_else(|e| e.into_inner());
        cache.retain(|_, (time, _)| time.elapsed() < Duration::from_secs(15 * 60));
        cache
            .entry(cache_key)
            .or_insert_with(|| (Instant::now(), Arc::default()))
            .1
            .clone()
    };
    cell.get_or_init(|| {
        launcher
            .map(|cli| read_cli_hosts(&cli, program, host))
            .unwrap_or_default()
    })
    .clone()
}

fn read_cli_hosts(
    launcher: &crate::core::task_browser::CliLauncher,
    program: &str,
    host: Option<&str>,
) -> HashSet<String> {
    let mut args = launcher.args.iter().map(String::as_str).collect::<Vec<_>>();
    let mut env = vec![("GH_PROMPT_DISABLED", "1"), ("GLAB_CHECK_UPDATE", "false")];
    args.extend(["auth", "status"]);
    #[cfg(feature = "gitlab")]
    if program == super::gitlab::CLI {
        super::gitlab::cli::scope_auth_status(host, &mut args, &mut env);
    }
    #[cfg(not(feature = "gitlab"))]
    let _ = (program, host, &mut env);
    let output = match cli_process::capture(&launcher.program, &args, &env, 10, None, None) {
        Ok((stdout, stderr)) => format!("{stdout}\n{stderr}"),
        Err(error) => error,
    };
    status_hosts(&output)
}

fn local_launcher(program: &str) -> Option<crate::core::task_browser::CliLauncher> {
    #[cfg(feature = "gitlab")]
    if program == "glab" {
        // Host discovery stays local: only an actual CLI operation may download.
        return super::gitlab::cli::GlabCli::default()
            .local_launcher()
            .ok()
            .flatten();
    }
    tool_detection::find_command(program).map(|path| crate::core::task_browser::CliLauncher {
        program: path.to_string_lossy().into_owned(),
        args: Vec::new(),
    })
}

#[cfg(all(test, unix, feature = "gitlab"))]
#[path = "tests/hosts.rs"]
mod tests;
