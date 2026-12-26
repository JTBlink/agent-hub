//! Pause local registration while the active desktop is a UU controller.
use super::hotkey::refresh_focus;
use std::sync::OnceLock;
use tauri::AppHandle;
use windows::{
    core::PWSTR,
    Win32::{
        Foundation::{CloseHandle, HWND},
        System::Threading::{
            OpenProcess, QueryFullProcessImageNameW, PROCESS_NAME_WIN32,
            PROCESS_QUERY_LIMITED_INFORMATION,
        },
        UI::{
            Accessibility::{SetWinEventHook, HWINEVENTHOOK},
            WindowsAndMessaging::{
                GetForegroundWindow, GetWindowThreadProcessId, EVENT_SYSTEM_FOREGROUND,
                WINEVENT_OUTOFCONTEXT,
            },
        },
    },
};

static HANDLE: OnceLock<AppHandle> = OnceLock::new();
pub(super) fn controller_active() -> bool {
    let mut pid = 0;
    let mut name = [0u16; 1024];
    let mut count = name.len() as u32;
    // Query only the current foreground process, never enumerate windows or inspect titles.
    unsafe {
        GetWindowThreadProcessId(GetForegroundWindow(), Some(&mut pid));
        let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else {
            return false;
        };
        let result = QueryFullProcessImageNameW(
            process,
            PROCESS_NAME_WIN32,
            PWSTR(name.as_mut_ptr()),
            &mut count,
        );
        let _ = CloseHandle(process);
        if result.is_err() {
            return false;
        }
    }
    let path = String::from_utf16_lossy(&name[..count as usize]);
    path.rsplit('\\')
        .next()
        .is_some_and(super::hotkey::remote_controller)
}
unsafe extern "system" fn foreground(
    _: HWINEVENTHOOK,
    _: u32,
    _: HWND,
    _: i32,
    _: i32,
    _: u32,
    _: u32,
) {
    if let Some(app) = HANDLE.get() {
        refresh_focus(app)
    }
}
pub(super) fn watch_controller(app: &AppHandle) {
    let _ = HANDLE.set(app.clone());
    // Out-of-context notifications run on the installing GUI thread until process exit.
    let hook = unsafe {
        SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(foreground),
            0,
            0,
            WINEVENT_OUTOFCONTEXT,
        )
    };
    if hook.is_invalid() {
        log::warn!("Unable to monitor remote desktop focus")
    }
}
