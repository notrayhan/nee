//! Tauri IPC commands exposed to the webview.

use crate::runner::run_prompt;
use crate::watcher::{start_watcher, WatcherSnapshot, WatcherState};
use pet_core::{build_clipboard_prompt, ClipboardAction, PromptRequest, PromptResponse, Settings};
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, State};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_opener::OpenerExt;

pub struct AppState {
    pub settings: Arc<Mutex<Settings>>,
    pub watcher: Arc<WatcherState>,
    pub settings_path: PathBuf,
}

pub fn load_settings(path: &PathBuf) -> Settings {
    std::fs::read_to_string(path)
        .ok()
        .and_then(|raw| serde_json::from_str::<Settings>(&raw).ok())
        .map(Settings::normalized)
        .unwrap_or_default()
}

pub fn save_settings(path: &PathBuf, settings: &Settings) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let json = serde_json::to_string_pretty(settings).map_err(|e| e.to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Settings {
    state.settings.lock().map(|g| g.clone()).unwrap_or_default()
}

#[tauri::command]
pub fn update_settings(app: AppHandle, state: State<'_, AppState>, next: Settings) -> Result<Settings, String> {
    let normalized = next.normalized();
    save_settings(&state.settings_path, &normalized)?;
    let should_restart = state
        .settings
        .lock()
        .map(|prev| {
            prev.opencode_bin != normalized.opencode_bin
                || prev.wsl_distro != normalized.wsl_distro
                || prev.open_target != normalized.open_target
        })
        .unwrap_or(false);
    if let Ok(mut guard) = state.settings.lock() {
        *guard = normalized.clone();
    }
    if should_restart {
        start_watcher(app, state.watcher.clone(), state.settings.clone());
    }
    Ok(normalized)
}

#[tauri::command]
pub fn get_snapshot(state: State<'_, AppState>) -> WatcherSnapshot {
    state
        .watcher
        .snapshot
        .lock()
        .map(|g| g.clone())
        .unwrap_or(WatcherSnapshot { db_path: None, agents: Vec::new(), status: "Unavailable".into() })
}

#[tauri::command]
pub fn restart_watcher(app: AppHandle, state: State<'_, AppState>) {
    start_watcher(app, state.watcher.clone(), state.settings.clone());
}

#[tauri::command]
pub async fn send_prompt(state: State<'_, AppState>, request: PromptRequest) -> Result<PromptResponse, String> {
    if request.prompt.trim().is_empty() {
        return Err("Prompt cannot be empty.".into());
    }
    let settings = state.settings.lock().map(|g| g.clone()).unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || run_prompt(&settings, &request))
        .await
        .map_err(|e| format!("Prompt task failed: {e}"))
}

#[tauri::command]
pub async fn run_clipboard_action(
    app: AppHandle,
    state: State<'_, AppState>,
    action: ClipboardAction,
) -> Result<PromptResponse, String> {
    let text = app.clipboard().read_text().map_err(|e| format!("Could not read clipboard: {e}"))?;
    let prompt = build_clipboard_prompt(action, &text).map_err(str::to_string)?;
    let settings = state.settings.lock().map(|g| g.clone()).unwrap_or_default();
    let req = PromptRequest { prompt, cwd: None, session_id: None };
    tauri::async_runtime::spawn_blocking(move || run_prompt(&settings, &req))
        .await
        .map_err(|e| format!("Clipboard task failed: {e}"))
}

#[tauri::command]
pub fn open_deep_link(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("opencode://") && !url.starts_with("openchamber://") {
        return Err("Unsupported session link scheme.".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    app.exit(0);
}
