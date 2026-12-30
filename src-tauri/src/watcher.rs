//! Background OpenCode database watcher with change detection and WSL discovery.

use crate::db::{read_opencode_sessions, stamp};
use pet_core::opencode::{candidate_db_paths, OpenCodeProvider};
use pet_core::{news, rows_to_agents, Agent, Settings};
use serde::Serialize;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::Duration;
use tauri::{AppHandle, Emitter};

#[derive(Clone, Debug, Serialize)]
pub struct WatcherSnapshot {
    pub db_path: Option<String>,
    pub agents: Vec<Agent>,
    pub status: String,
}

pub struct WatcherState {
    generation: AtomicU64,
    running: AtomicBool,
    pub snapshot: Mutex<WatcherSnapshot>,
}

impl Default for WatcherState {
    fn default() -> Self {
        Self {
            generation: AtomicU64::new(0),
            running: AtomicBool::new(false),
            snapshot: Mutex::new(WatcherSnapshot {
                db_path: None,
                agents: Vec::new(),
                status: "Starting watcher".into(),
            }),
        }
    }
}

pub fn discover_opencode_db(settings: &Settings) -> Option<PathBuf> {
    let xdg = std::env::var("XDG_DATA_HOME").ok();
    let home = std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).ok();
    for path in candidate_db_paths(xdg.as_deref(), home.as_deref()) {
        if path.is_file() {
            return Some(path);
        }
    }
    discover_wsl_db(settings.wsl_distro.as_deref())
}

#[cfg(windows)]
fn discover_wsl_db(distro_hint: Option<&str>) -> Option<PathBuf> {
    let mut distros = Vec::new();
    if let Some(d) = distro_hint.filter(|s| !s.trim().is_empty()) {
        distros.push(d.trim().to_string());
    } else if let Ok(out) = std::process::Command::new("wsl.exe").args(["-l", "-q"]).output() {
        let text = decode_wsl_output(&out.stdout);
        for line in text.lines().map(str::trim).filter(|l| !l.is_empty()) {
            distros.push(line.to_string());
        }
    }
    for distro in distros {
        let home_root = PathBuf::from(format!(r"\\wsl.localhost\{distro}\home"));
        if let Ok(entries) = std::fs::read_dir(&home_root) {
            for entry in entries.flatten() {
                let candidate = entry.path().join(".local").join("share").join("opencode").join("opencode.db");
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

#[cfg(windows)]
fn decode_wsl_output(bytes: &[u8]) -> String {
    // `wsl.exe -l -q` outputs UTF-16LE on Windows.
    if bytes.len() >= 2 && bytes.len() % 2 == 0 && bytes.contains(&0) {
        let units: Vec<u16> = bytes.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
    } else {
        String::from_utf8_lossy(bytes).into_owned()
    }
}

#[cfg(not(windows))]
fn discover_wsl_db(_distro_hint: Option<&str>) -> Option<PathBuf> {
    None
}

pub fn start_watcher(app: AppHandle, state: Arc<WatcherState>, settings: Arc<Mutex<Settings>>) {
    let gen = state.generation.fetch_add(1, Ordering::SeqCst) + 1;
    state.running.store(true, Ordering::SeqCst);

    thread::spawn(move || {
        let mut last_stamp = None;
        let mut last_agents: Vec<Agent> = Vec::new();
        let mut last_db: Option<PathBuf> = None;

        while state.generation.load(Ordering::SeqCst) == gen {
            let cfg = settings.lock().map(|g| g.clone()).unwrap_or_default();
            let provider = OpenCodeProvider::new(cfg.opencode_bin.clone(), cfg.wsl_distro.clone(), cfg.open_target);
            let db_path = discover_opencode_db(&cfg);

            if db_path != last_db {
                last_stamp = None;
                last_db = db_path.clone();
            }

            if let Some(path) = db_path {
                let current_stamp = stamp(&path);
                if current_stamp != last_stamp {
                    last_stamp = current_stamp;
                    if let Some(rows) = read_opencode_sessions(&path) {
                        let agents = rows_to_agents(&rows, &provider);
                        let changed: Vec<Agent> = news(&last_agents, &agents).into_iter().cloned().collect();
                        last_agents = agents.clone();

                        let snap = WatcherSnapshot {
                            db_path: Some(path.to_string_lossy().into_owned()),
                            agents,
                            status: "Watching OpenCode".into(),
                        };
                        if let Ok(mut guard) = state.snapshot.lock() {
                            *guard = snap.clone();
                        }
                        let _ = app.emit("sessions-updated", &snap);
                        if !changed.is_empty() {
                            let _ = app.emit("session-news", &changed);
                        }
                    } else {
                        let snap = WatcherSnapshot {
                            db_path: Some(path.to_string_lossy().into_owned()),
                            agents: Vec::new(),
                            status: "OpenCode DB found, waiting for readable sessions".into(),
                        };
                        if let Ok(mut guard) = state.snapshot.lock() {
                            *guard = snap.clone();
                        }
                        let _ = app.emit("sessions-updated", &snap);
                    }
                }
            } else {
                let snap = WatcherSnapshot {
                    db_path: None,
                    agents: Vec::new(),
                    status: "OpenCode database not found yet".into(),
                };
                let changed_status = state
                    .snapshot
                    .lock()
                    .map(|g| g.db_path.is_some() || g.status != snap.status)
                    .unwrap_or(false);
                if changed_status {
                    if let Ok(mut guard) = state.snapshot.lock() {
                        *guard = snap.clone();
                    }
                    let _ = app.emit("sessions-updated", &snap);
                }
            }

            thread::sleep(Duration::from_secs(2));
        }
        state.running.store(false, Ordering::SeqCst);
    });
}
