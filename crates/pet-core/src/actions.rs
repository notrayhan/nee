//! Clipboard and selection quick-action prompt templates.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ClipboardAction {
    Summarize,
    Explain,
    Fix,
}

const MAX_CLIPBOARD_CHARS: usize = 12_000;

/// Builds a concise prompt from clipboard text, capping length so quick prompts stay responsive.
pub fn build_clipboard_prompt(action: ClipboardAction, text: &str) -> Result<String, &'static str> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return Err("Clipboard is empty. Copy text first.");
    }
    let clipped: String = trimmed.chars().take(MAX_CLIPBOARD_CHARS).collect();
    let suffix = if trimmed.chars().count() > MAX_CLIPBOARD_CHARS {
        "\n\n[Truncated at 12,000 characters.]"
    } else {
        ""
    };
    let instruction = match action {
        ClipboardAction::Summarize => "Summarize this text in a few plain bullet points:",
        ClipboardAction::Explain => "Explain what this does or means in plain English:",
        ClipboardAction::Fix => "Fix bugs, typos, or unclear phrasing in this text. Return the fixed version first, then a short note of what changed:",
    };
    Ok(format!("{instruction}\n\n{clipped}{suffix}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_clipboard() {
        assert!(build_clipboard_prompt(ClipboardAction::Summarize, "   \n").is_err());
    }

    #[test]
    fn formats_and_truncates_large_clipboard() {
        let prompt = build_clipboard_prompt(ClipboardAction::Fix, "teh bug").unwrap();
        assert!(prompt.contains("teh bug"));
        let huge = "a".repeat(MAX_CLIPBOARD_CHARS + 50);
        let clipped = build_clipboard_prompt(ClipboardAction::Explain, &huge).unwrap();
        assert!(clipped.contains("Truncated"));
    }
}
