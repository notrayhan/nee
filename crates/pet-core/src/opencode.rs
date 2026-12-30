//! OpenCode adapter: SQL queries, row parsing, deep links, and CLI prompt command builder.
//! SQL logic is adapted from fursonek-smooth/crates/platform/src/opencode.rs.

use crate::config::OpenTarget;
use crate::provider::{CommandSpec, PromptRequest, PromptResponse, Provider, Row};
use serde_json::Value;
use std::path::PathBuf;

/// OpenCode v2 query. `?1` is current unix time in milliseconds.
/// Sessions untouched for 12h are treated as no longer busy to ignore crashed runs.
/// Sessions untouched for 48h or archived are excluded.
pub const SESSIONS_V2_SQL: &str = "
WITH s AS (
  SELECT *, COALESCE(time_busy > COALESCE(time_idle, 0), 0) AND time_updated > ?1 - 43200000 AS busy
  FROM session_v2
  WHERE time_updated > ?1 - 172800000 AND time_archived IS NULL
)
SELECT id, title, directory, parent_id, time_busy,
  CASE
    WHEN busy THEN 'running'
    WHEN idle_outcome = 'succeeded' THEN 'completed'
    WHEN idle_outcome = 'failed' THEN 'failed'
    ELSE ''
  END,
  CASE
    WHEN busy AND EXISTS (
      SELECT 1 FROM session_part p
      WHERE p.session_id = s.id AND p.type = 'tool'
        AND json_extract(p.data, '$.name') = 'question'
        AND json_extract(p.data, '$.state.status') = 'running'
    ) THEN 'user_input'
    ELSE ''
  END,
  time_updated
FROM s";

/// Legacy OpenCode v1 query (session/message/part tables). `?1` is current unix time in ms.
pub const LEGACY_SESSIONS_SQL: &str = "
WITH s AS (
  SELECT s.*, m.id AS last, m.data, json_extract(m.data, '$.error.name') AS error,
    COALESCE((SELECT MAX(p.time_updated) FROM part p WHERE p.message_id = m.id), m.time_created) AS heard
  FROM session s
  LEFT JOIN message m ON m.id = (
    SELECT n.id FROM message n WHERE n.session_id = s.id ORDER BY n.time_created DESC, n.id DESC LIMIT 1
  )
  WHERE s.time_updated > ?1 - 172800000 AND s.time_archived IS NULL
)
SELECT id, title, directory, parent_id, last,
  CASE
    WHEN error = 'MessageAbortedError' THEN ''
    WHEN error IS NOT NULL THEN 'failed'
    WHEN json_extract(data, '$.time.completed') IS NOT NULL
      AND COALESCE(json_extract(data, '$.finish'), '') NOT IN ('tool-calls', 'unknown') THEN 'completed'
    WHEN heard > ?1 - 1800000 THEN 'running'
    ELSE ''
  END,
  CASE
    WHEN heard > ?1 - 43200000 AND EXISTS (
      SELECT 1 FROM part p
      WHERE p.message_id = last
        AND json_extract(p.data, '$.tool') = 'question'
        AND json_extract(p.data, '$.state.status') = 'running'
    ) THEN 'user_input'
    ELSE ''
  END,
  time_updated
FROM s";

/// Parses one 8-column row returned by `SESSIONS_V2_SQL` or `LEGACY_SESSIONS_SQL`.
pub fn parse_row(cols: &[String]) -> Option<Row> {
    if cols.len() != 8 {
        return None;
    }
    let directory = &cols[2];
    let project = directory
        .trim_end_matches(['/', '\\'])
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or_default()
        .to_string();
    let title = if cols[1].trim().is_empty() { "OpenCode".to_string() } else { cols[1].trim().to_string() };
    let updated_ms = cols[7].parse::<i64>().unwrap_or(0);
    Some(Row {
        id: cols[0].clone(),
        title,
        project,
        parent: cols[3].clone(),
        run: cols[4].clone(),
        status: cols[5].clone(),
        request: cols[6].clone(),
        updated_ms,
        ..Default::default()
    })
}

/// Percent-encodes a URL path segment (RFC 3986 unreserved characters pass through).
pub fn encode_url_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push('%');
            out.push(hex_digit(b >> 4));
            out.push(hex_digit(b & 0x0f));
        }
    }
    out
}

fn hex_digit(v: u8) -> char {
    match v {
        0..=9 => (b'0' + v) as char,
        10..=15 => (b'A' + (v - 10)) as char,
        _ => '0',
    }
}

pub fn session_link(target: OpenTarget, session_id: &str) -> String {
    let id = encode_url_component(session_id);
    match target {
        OpenTarget::OpenCode => format!("opencode://session/{id}"),
        OpenTarget::OpenChamber => format!("openchamber://session/{id}?host=local"),
    }
}

/// Builds candidate local OpenCode SQLite database paths from environment variables.
pub fn candidate_db_paths(xdg_data_home: Option<&str>, user_home: Option<&str>) -> Vec<PathBuf> {
    let mut paths = Vec::new();
    if let Some(xdg) = xdg_data_home.filter(|s| !s.is_empty()) {
        paths.push(PathBuf::from(xdg).join("opencode").join("opencode.db"));
    }
    if let Some(home) = user_home.filter(|s| !s.is_empty()) {
        paths.push(PathBuf::from(home).join(".local").join("share").join("opencode").join("opencode.db"));
    }
    paths
}

#[derive(Clone, Debug)]
pub struct OpenCodeProvider {
    pub bin: String,
    pub wsl_distro: Option<String>,
    pub open_target: OpenTarget,
}

impl Default for OpenCodeProvider {
    fn default() -> Self {
        Self { bin: "opencode".to_string(), wsl_distro: None, open_target: OpenTarget::OpenCode }
    }
}

impl OpenCodeProvider {
    pub fn new(bin: Option<String>, wsl_distro: Option<String>, open_target: OpenTarget) -> Self {
        let bin = bin.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).unwrap_or_else(|| "opencode".into());
        let wsl_distro = wsl_distro.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        Self { bin, wsl_distro, open_target }
    }

    /// Builds a WSL-routed command for Windows hosts running OpenCode inside WSL2.
    pub fn build_wsl_command(&self, req: &PromptRequest) -> CommandSpec {
        let mut args = Vec::new();
        if let Some(distro) = &self.wsl_distro {
            args.push("-d".to_string());
            args.push(distro.clone());
        }
        args.push("--exec".to_string());
        args.push(self.bin.clone());
        args.extend(run_args(req));
        CommandSpec { program: "wsl.exe".to_string(), args, cwd: None }
    }
}

fn run_args(req: &PromptRequest) -> Vec<String> {
    let mut args = vec!["run".to_string(), "--format".to_string(), "json".to_string()];
    if let Some(sid) = req.session_id.as_deref().filter(|s| !s.trim().is_empty()) {
        args.push("--session".to_string());
        args.push(sid.trim().to_string());
    }
    args.push(req.prompt.clone());
    args
}

impl Provider for OpenCodeProvider {
    fn id(&self) -> &'static str {
        "opencode"
    }

    fn label(&self) -> &'static str {
        "OpenCode"
    }

    fn deep_link(&self, session_id: &str) -> String {
        session_link(self.open_target, session_id)
    }

    fn build_prompt_command(&self, req: &PromptRequest) -> CommandSpec {
        CommandSpec { program: self.bin.clone(), args: run_args(req), cwd: req.cwd.clone() }
    }

    fn parse_prompt_output(&self, stdout: &str, stderr: &str, success: bool) -> PromptResponse {
        // Parse newline-delimited JSON events when `--format json` succeeds; fall back to raw text.
        let mut texts = Vec::new();
        let mut session_id = None;
        for line in stdout.lines().map(str::trim).filter(|l| l.starts_with('{')) {
            if let Ok(v) = serde_json::from_str::<Value>(line) {
                if session_id.is_none() {
                    session_id = v
                        .get("sessionID")
                        .or_else(|| v.get("session_id"))
                        .and_then(Value::as_str)
                        .map(String::from);
                }
                if let Some(t) = v.get("part").and_then(|p| p.get("text")).and_then(Value::as_str) {
                    texts.push(t.to_string());
                } else if let Some(t) = v.get("text").and_then(Value::as_str) {
                    texts.push(t.to_string());
                }
            }
        }
        let body = if !texts.is_empty() {
            texts.join("")
        } else if success {
            stdout.trim().to_string()
        } else {
            let err = stderr.trim();
            if err.is_empty() { stdout.trim().to_string() } else { err.to_string() }
        };
        PromptResponse { provider: self.id().to_string(), text: body, session_id, ok: success }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_session_links() {
        assert_eq!(session_link(OpenTarget::OpenCode, "ses_a b/1"), "opencode://session/ses_a%20b%2F1");
        assert_eq!(session_link(OpenTarget::OpenChamber, "ses_1"), "openchamber://session/ses_1?host=local");
    }

    #[test]
    fn parses_row_and_derives_project_name() {
        let cols: Vec<String> = ["ses_1", "  ", r"C:\work\desktop-pet\", "", "99", "running", "user_input", "1700000000000"]
            .into_iter()
            .map(String::from)
            .collect();
        let row = parse_row(&cols).unwrap();
        assert_eq!(row.title, "OpenCode");
        assert_eq!(row.project, "desktop-pet");
        assert_eq!(row.status, "running");
        assert_eq!(row.request, "user_input");
        assert_eq!(row.updated_ms, 1_700_000_000_000);
        assert!(parse_row(&cols[..7]).is_none());
    }

    #[test]
    fn builds_native_and_wsl_commands() {
        let p = OpenCodeProvider::new(None, Some("Ubuntu".into()), OpenTarget::OpenCode);
        let req = PromptRequest { prompt: "hi".into(), cwd: Some("/work".into()), session_id: Some("ses_1".into()) };
        let native = p.build_prompt_command(&req);
        assert_eq!(native.program, "opencode");
        assert_eq!(native.args, vec!["run", "--format", "json", "--session", "ses_1", "hi"]);
        let wsl = p.build_wsl_command(&req);
        assert_eq!(wsl.program, "wsl.exe");
        assert_eq!(wsl.args, vec!["-d", "Ubuntu", "--exec", "opencode", "run", "--format", "json", "--session", "ses_1", "hi"]);
    }

    #[test]
    fn parses_json_stream_and_plain_error() {
        let p = OpenCodeProvider::default();
        let stream = "{\"sessionID\":\"ses_9\",\"part\":{\"text\":\"Hello \"}}\n{\"part\":{\"text\":\"world\"}}";
        let ok = p.parse_prompt_output(stream, "", true);
        assert!(ok.ok);
        assert_eq!(ok.text, "Hello world");
        assert_eq!(ok.session_id.as_deref(), Some("ses_9"));
        let err = p.parse_prompt_output("", "opencode not found", false);
        assert!(!err.ok);
        assert_eq!(err.text, "opencode not found");
    }

    #[test]
    fn builds_candidate_db_paths() {
        let paths = candidate_db_paths(Some("/xdg"), Some("/home/u"));
        assert_eq!(paths.len(), 2);
        assert!(paths[0].ends_with("opencode/opencode.db") || paths[0].ends_with(r"opencode\opencode.db"));
        assert!(paths[1].ends_with("opencode/opencode.db") || paths[1].ends_with(r"opencode\opencode.db"));
    }
}
