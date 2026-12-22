//! Read only the desktop lifecycle records, never raw terminal output.
use crate::core::{
    central_repo,
    terminal::{
        trace::{self, Event, MARKER},
        HC_TAB_PREFIX,
    },
};
use anyhow::{bail, Result};
use serde_json::{json, Value};
use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader},
    path::Path,
};

const SPACE_FIELD: &str = "hc_space";

#[derive(clap::Args, Debug)]
pub(super) struct TraceArgs {
    /// 精确匹配终端、Tab、Pane、会话、请求或快捷指令 ID，如 t250。
    id: Option<String>,
    /// 最多返回多少条最近事件。
    #[arg(long, default_value_t=50,value_parser=clap::value_parser!(u16).range(1..=500))]
    limit: u16,
}

fn explanation(event: &Value) -> &'static str {
    if event["result"] == trace::FAILED {
        return "操作失败，不能据此认定已创建";
    }
    match event["operation"].as_str() {
        Some(trace::REQUEST) => "桌面收到创建请求，尚未确认启动",
        Some(trace::SPAWN) => "HC 已启动终端，尚未确认布局发布和桌面挂接",
        Some(trace::ATTACH) => "挂接已有终端，不能据此推断创建来源",
        Some(trace::PUBLISH) => match event["kind"].as_str() {
            Some(trace::MANAGED) => "受管任务写入共享布局",
            Some(trace::SPLIT_RIGHT | trace::SPLIT_DOWN) => "HC 分屏",
            Some(trace::NEW_TAB) => "HC 新建标签",
            _ => "写入 HC 共享布局",
        },
        Some(trace::CREATE) => match event["source"].as_str() {
            Some(trace::DESKTOP_ACTION) => "桌面发起的 Herdr 新建或分屏操作",
            Some("menu" | "tab_menu") => "桌面菜单新建",
            Some("toolbar") => "桌面工具栏快捷指令",
            Some("external") => "外部快捷指令请求，可能来自 CLI 或脚本",
            Some("workspace") => "工作区初始化自动创建",
            Some("restore") => "恢复已保存的布局",
            Some("split") => "桌面分屏",
            Some("sidebar") => "侧栏终端",
            Some("preview") => "预览页面",
            Some("script") => "运行脚本",
            Some("development") => "开发服务",
            _ => "未记录具体触发入口",
        },
        _ => "未知操作",
    }
}

fn matches_id(fields: &Value, id: &str) -> bool {
    [
        "request",
        "tab",
        "pane",
        "session",
        "hc_session",
        "terminal",
        "shortcut",
        "hc_pane",
        "hc_tab",
    ]
    .iter()
    .any(|key| fields[*key] == id)
        || fields["hc_pane"]
            .as_str()
            .and_then(|pane| pane.strip_prefix("hc:"))
            == Some(id)
        || id
            .strip_prefix(HC_TAB_PREFIX)
            .and_then(|path| path.split_once('/'))
            .is_some_and(|(space, tab)| fields[SPACE_FIELD] == space && fields["hc_tab"] == tab)
}

fn read_events(dir: &Path, args: &TraceArgs) -> Result<VecDeque<Value>> {
    let stem = central_repo::APP_LOG_FILE_STEM;
    let current = format!("{stem}.log");
    let mut files = Vec::new();
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(VecDeque::new()),
        Err(e) => return Err(e.into()),
    };
    for entry in entries {
        let entry = entry?;
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if (name == current || (name.starts_with(&format!("{stem}_")) && name.ends_with(".log")))
            && entry.file_type()?.is_file()
        {
            files.push((name == current, entry.path()));
        }
    }
    files.sort();
    let mut events = VecDeque::new();
    for (_, path) in files {
        for line in BufReader::new(fs::File::open(path)?).split(b'\n') {
            let line = line?;
            let Ok(line) = std::str::from_utf8(&line) else {
                continue;
            };
            let Some((header, payload)) = line.split_once(MARKER) else {
                continue;
            };
            if !header.ends_with("::terminal::trace] ") {
                continue;
            }
            let Ok(event) = serde_json::from_str::<Event>(payload) else {
                continue;
            };
            let mut fields = event.fields();
            if args
                .id
                .as_deref()
                .is_some_and(|id| !matches_id(&fields, id))
            {
                continue;
            }
            if let Some(object) = fields.as_object_mut() {
                object.remove(SPACE_FIELD);
            }
            let Some(time) = header.split_whitespace().next() else {
                continue;
            };
            if chrono::DateTime::parse_from_rfc3339(time).is_err() {
                continue;
            }
            fields["time"] = json!(time);
            fields["explanation"] = json!(explanation(&fields));
            if events.len() == usize::from(args.limit) {
                events.pop_front();
            }
            events.push_back(fields);
        }
    }
    Ok(events)
}

pub(super) fn run(args: &TraceArgs, json_output: bool) -> Result<()> {
    if args.id.as_ref().is_some_and(|s| s.trim().is_empty()) {
        bail!("查询 ID 不能为空")
    }
    let events = read_events(&central_repo::log_dir(), args)?;
    let message = if events.is_empty() {
        "没有匹配记录，无法判断创建来源。请核对桌面版本、ID 和日志保留时间。"
    } else {
        "create 表示启动，publish 表示写入 HC 布局，attach 仅表示挂接。"
    };
    if json_output {
        super::print_json(&json!({"events":events,"message":message}), true);
    } else {
        println!("{message}");
        for event in events {
            println!(
                "{}",
                event
                    .as_object()
                    .unwrap()
                    .iter()
                    .map(|(k, v)| format!("{k}={}", v.as_str().unwrap_or_default()))
                    .collect::<Vec<_>>()
                    .join(" ")
            );
        }
    }
    Ok(())
}

#[cfg(test)]
#[path = "tests/terminal_trace.rs"]
mod tests;
