//! Screenshot actions execute in the same local desktop instance as the tray.
use crate::core::quick_shot::request::Request;
use anyhow::{ensure, Result};
use clap::{Args, Subcommand, ValueEnum};
use std::path::PathBuf;

#[derive(Debug, Args)]
pub struct ScreenshotArgs {
    #[command(subcommand)]
    command: Option<Command>,
}
#[derive(Debug, Subcommand)]
enum Command {
    /// 在当前电脑打开交互截图窗口。
    Open,
    /// 截取鼠标所在显示器，默认在图片目录的 AgentHub 子目录新建 PNG。
    Capture {
        /// 相对显示器左上角的原图像素，按 X,Y,宽,高 填写。
        #[arg(long,value_parser=parse_region,value_name="X,Y,W,H")]
        region: Option<[u32; 4]>,
        /// 新建 PNG 文件，父目录需存在，不覆盖已有文件。
        #[arg(short, long, conflicts_with = "copy")]
        output: Option<PathBuf>,
        /// 仅复制到当前电脑的剪贴板。远程软件可能同步剪贴板。
        #[arg(long)]
        copy: bool,
    },
    /// 查看和修改当前电脑的全局截图键及完成动作。
    Shortcut {
        #[command(subcommand)]
        command: Option<Shortcut>,
    },
}
#[derive(Debug, Subcommand)]
enum Shortcut {
    /// 查看当前设置和系统注册状态。
    Show,
    /// 自定义截图键或完成动作。
    Set {
        /// 例如 Ctrl+Shift+G。
        #[arg(required_unless_present = "on_confirm")]
        key: Option<String>,
        /// 按 Enter 或双击选区时的动作。
        #[arg(long, value_enum)]
        on_confirm: Option<Output>,
    },
    /// 关闭全局截图键，保留菜单入口。
    Clear,
    /// 恢复平台默认组合键，保留完成动作。
    Reset,
}
#[derive(Debug, Clone, ValueEnum)]
enum Output {
    Copy,
    Save,
}

fn parse_region(text: &str) -> Result<[u32; 4], String> {
    let fields = text
        .split(',')
        .map(|part| part.trim().parse::<u32>())
        .collect::<Result<Vec<_>, _>>()
        .map_err(|_| "Expected X,Y,W,H")?;
    let region: [u32; 4] = fields.try_into().map_err(|_| "Expected X,Y,W,H")?;
    if region[2] == 0 || region[3] == 0 {
        return Err("Width and height must be positive".into());
    }
    Ok(region)
}
impl ScreenshotArgs {
    pub(super) fn request(&self) -> Result<Request> {
        Ok(match &self.command {
            None | Some(Command::Open) => Request::Open,
            Some(Command::Capture {
                region,
                output,
                copy,
            }) => {
                let output = output
                    .as_ref()
                    .map(|p| std::env::current_dir().map(|cwd| cwd.join(p)))
                    .transpose()?;
                if let Some(path) = &output {
                    ensure!(
                        path.extension()
                            .is_some_and(|e| e.eq_ignore_ascii_case("png")),
                        "Expected a .png output path"
                    );
                    ensure!(!path.try_exists()?, "Output file already exists");
                }
                Request::Capture {
                    region: *region,
                    output,
                    copy: *copy,
                }
            }
            Some(Command::Shortcut { command }) => match command {
                None | Some(Shortcut::Show) => Request::Show,
                Some(Shortcut::Clear) => Request::Clear,
                Some(Shortcut::Reset) => Request::Reset,
                Some(Shortcut::Set { key, on_confirm }) => Request::Set {
                    key: key.clone(),
                    copy: on_confirm.as_ref().map(|v| matches!(v, Output::Copy)),
                },
            },
        })
    }
}
pub fn run(args: &ScreenshotArgs, json: bool) -> Result<()> {
    let value = super::desktop_bridge::request(
        serde_json::json!({"kind":"screenshot","request":args.request()?}),
    )?;
    super::print_json(&value, json);
    Ok(())
}
