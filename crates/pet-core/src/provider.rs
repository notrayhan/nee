//! Pluggable AI provider seam and shared session state machine.
//! Adapted from fursonek-smooth/crates/core/src/agents.rs.

use serde::{Deserialize, Serialize};
use serde_json::Value;

/// Raw session row extracted from a provider's local store.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Row {
    pub id: String,
    pub title: String,
    pub project: String,
    pub parent: String,
    pub run: String,
    pub status: String,
    pub queued: bool,
    pub request: String,
    pub background: String,
    pub updated_ms: i64,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Phase {
    #[default]
    Idle,
    Working,
    Question,
    Approval,
    Done,
    Failed,
}

impl Phase {
    /// True when the agent cannot continue without user input.
    pub fn waits(self) -> bool {
        matches!(self, Phase::Question | Phase::Approval)
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Agent {
    pub id: String,
    pub title: String,
    pub project: String,
    pub run: String,
    pub phase: Phase,
    pub provider: String,
    pub deep_link: String,
    pub updated_ms: i64,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromptRequest {
    pub prompt: String,
    pub cwd: Option<String>,
    pub session_id: Option<String>,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromptResponse {
    pub provider: String,
    pub text: String,
    pub session_id: Option<String>,
    pub ok: bool,
}

/// Process invocation returned by a provider adapter so core stays IO-free.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct CommandSpec {
    pub program: String,
    pub args: Vec<String>,
    pub cwd: Option<String>,
}

/// Seam implemented by each AI CLI provider (OpenCode in v1; agy, Codex, etc. later).
pub trait Provider: Send + Sync {
    fn id(&self) -> &'static str;
    fn label(&self) -> &'static str;
    fn deep_link(&self, session_id: &str) -> String;
    fn build_prompt_command(&self, req: &PromptRequest) -> CommandSpec;
    fn parse_prompt_output(&self, stdout: &str, stderr: &str, success: bool) -> PromptResponse;
}

fn phase_of(r: &Row) -> Phase {
    match r.request.as_str() {
        "user_input" => return Phase::Question,
        "" | "auth_refresh" => {}
        _ => return Phase::Approval,
    }
    let tasks = serde_json::from_str::<Value>(&r.background).ok();
    let tasks = tasks.as_ref().and_then(Value::as_array).map_or(&[][..], Vec::as_slice);
    let flag = |t: &Value, k: &str| t.get(k).and_then(Value::as_bool) == Some(true);
    if tasks.iter().any(|t| flag(t, "needsUserAction")) {
        return Phase::Question;
    }
    let more = r.queued
        || tasks.iter().any(|t| {
            flag(t, "awaited") || matches!(t.get("kind").and_then(Value::as_str), Some("subagent" | "background_task"))
        });
    match r.status.as_str() {
        "preparing" | "starting" | "running" | "waiting" => Phase::Working,
        "completed" if more => Phase::Working,
        "completed" => Phase::Done,
        "failed" => Phase::Failed,
        _ => Phase::Idle,
    }
}

/// Converts raw rows into top-level agents, propagating child questions/approvals up to their root.
pub fn rows_to_agents(rows: &[Row], provider: &dyn Provider) -> Vec<Agent> {
    let mut out: Vec<Agent> = rows
        .iter()
        .filter(|r| r.parent.is_empty())
        .map(|r| Agent {
            id: r.id.clone(),
            title: r.title.trim().to_string(),
            project: r.project.clone(),
            run: r.run.clone(),
            phase: phase_of(r),
            provider: provider.id().to_string(),
            deep_link: provider.deep_link(&r.id),
            updated_ms: r.updated_ms,
        })
        .collect();

    for r in rows.iter().filter(|r| !r.parent.is_empty()) {
        let child_phase = phase_of(r);
        if !child_phase.waits() {
            continue;
        }
        let mut top = r;
        // Bound walk by row count so cyclic parent pointers terminate.
        for _ in 0..rows.len() {
            match rows.iter().find(|p| p.id == top.parent) {
                Some(p) => top = p,
                None => break,
            }
        }
        if let Some(a) = out.iter_mut().find(|a| a.id == top.id && a.phase == Phase::Working) {
            a.phase = child_phase;
        }
    }

    out.sort_by(|a, b| {
        let rank = |p: Phase| match p {
            Phase::Question | Phase::Approval => 0,
            Phase::Working => 1,
            Phase::Failed => 2,
            Phase::Done => 3,
            Phase::Idle => 4,
        };
        rank(a.phase).cmp(&rank(b.phase)).then_with(|| b.updated_ms.cmp(&a.updated_ms))
    });
    out
}

/// Sessions that newly deserve the user's attention compared to the previous poll.
pub fn news<'a>(prev: &[Agent], next: &'a [Agent]) -> Vec<&'a Agent> {
    next.iter()
        .filter(|a| {
            let before = prev.iter().find(|b| b.id == a.id);
            match a.phase {
                Phase::Idle | Phase::Working => false,
                Phase::Question | Phase::Approval => before.is_none_or(|b| b.phase != a.phase),
                Phase::Done | Phase::Failed => {
                    before.is_some_and(|b| b.run != a.run || b.phase == Phase::Working || b.phase.waits())
                }
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FakeProvider;
    impl Provider for FakeProvider {
        fn id(&self) -> &'static str {
            "fake"
        }
        fn label(&self) -> &'static str {
            "Fake"
        }
        fn deep_link(&self, session_id: &str) -> String {
            format!("fake://{session_id}")
        }
        fn build_prompt_command(&self, req: &PromptRequest) -> CommandSpec {
            CommandSpec { program: "fake".into(), args: vec![req.prompt.clone()], cwd: req.cwd.clone() }
        }
        fn parse_prompt_output(&self, stdout: &str, stderr: &str, success: bool) -> PromptResponse {
            PromptResponse {
                provider: "fake".into(),
                text: if success { stdout } else { stderr }.trim().into(),
                session_id: None,
                ok: success,
            }
        }
    }

    fn row(id: &str, status: &str) -> Row {
        Row { id: id.into(), title: format!("{id} "), run: "1".into(), status: status.into(), ..Default::default() }
    }

    #[test]
    fn maps_phases_and_propagates_child_wait() {
        let rows = vec![
            row("root", "running"),
            Row { parent: "root".into(), ..row("mid", "running") },
            Row { parent: "mid".into(), request: "permission".into(), ..row("leaf", "running") },
            Row { updated_ms: 99, ..row("done", "completed") },
        ];
        let agents = rows_to_agents(&rows, &FakeProvider);
        assert_eq!(agents.len(), 2);
        assert_eq!(agents[0].id, "root");
        assert_eq!(agents[0].phase, Phase::Approval);
        assert_eq!(agents[0].deep_link, "fake://root");
        assert_eq!(agents[1].id, "done");
        assert_eq!(agents[1].phase, Phase::Done);
    }

    #[test]
    fn survives_parent_cycles() {
        let rows = vec![
            Row { parent: "b".into(), ..row("a", "running") },
            Row { parent: "a".into(), request: "user_input".into(), ..row("b", "running") },
        ];
        assert!(rows_to_agents(&rows, &FakeProvider).is_empty());
    }

    #[test]
    fn detects_only_actionable_transitions() {
        let mk = |status: &str, run: &str, req: &str| {
            rows_to_agents(&[Row { run: run.into(), request: req.into(), ..row("a", status) }], &FakeProvider)
        };
        let done = mk("completed", "1", "");
        let work = mk("running", "1", "");
        let ask = mk("running", "1", "user_input");
        assert!(news(&[], &done).is_empty());
        assert_eq!(news(&work, &done).len(), 1);
        assert_eq!(news(&done, &mk("completed", "2", "")).len(), 1);
        assert_eq!(news(&[], &ask).len(), 1);
        assert!(news(&ask, &ask).is_empty());
    }
}
