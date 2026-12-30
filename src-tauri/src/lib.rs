mod commands;
mod db;
mod runner;
mod watcher;

use commands::{
    get_settings, get_snapshot, load_settings, open_deep_link, quit_app, restart_watcher, run_clipboard_action,
    send_prompt, update_settings, AppState,
};
use std::sync::{Arc, Mutex};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use watcher::{start_watcher, WatcherState};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state() == ShortcutState::Pressed {
                        if let Some(win) = app.get_webview_window("main") {
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                        let _ = app.emit("toggle-bubble", ());
                    }
                })
                .build(),
        )
        .setup(|app| {
            let config_dir = app.path().app_config_dir()?;
            let settings_path = config_dir.join("settings.json");
            let initial_settings = load_settings(&settings_path);
            let hotkey = initial_settings.hotkey.clone();

            let settings = Arc::new(Mutex::new(initial_settings));
            let watcher = Arc::new(WatcherState::default());

            app.manage(AppState { settings: settings.clone(), watcher: watcher.clone(), settings_path });

            if let Err(err) = app.global_shortcut().register(hotkey.as_str()) {
                eprintln!("desktop-pet: could not register global hotkey {hotkey}: {err}");
            }

            let show = MenuItem::with_id(app, "show", "Show / Toggle Bubble", true, None::<&str>)?;
            let focus = MenuItem::with_id(app, "focus", "Toggle Focus Mode", true, None::<&str>)?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show, &focus, &quit])?;

            let mut tray = TrayIconBuilder::new().menu(&menu).tooltip("desktop-pet");
            if let Some(icon) = app.default_window_icon() {
                tray = tray.icon(icon.clone());
            }
            tray.on_menu_event(|app, event| match event.id.as_ref() {
                "show" => {
                    if let Some(win) = app.get_webview_window("main") {
                        let _ = win.show();
                        let _ = win.set_focus();
                    }
                    let _ = app.emit("toggle-bubble", ());
                }
                "focus" => {
                    let _ = app.emit("toggle-focus", ());
                }
                "quit" => app.exit(0),
                _ => {}
            })
            .build(app)?;

            start_watcher(app.handle().clone(), watcher, settings);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_settings,
            update_settings,
            get_snapshot,
            restart_watcher,
            send_prompt,
            run_clipboard_action,
            open_deep_link,
            quit_app
        ])
        .run(tauri::generate_context!())
        .expect("error while running desktop-pet");
}
