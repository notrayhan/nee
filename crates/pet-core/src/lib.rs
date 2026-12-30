pub mod actions;
pub mod config;
pub mod opencode;
pub mod provider;

pub use actions::{build_clipboard_prompt, ClipboardAction};
pub use config::{Corner, OpenTarget, PaletteId, PetId, Settings, ThemeMode};
pub use opencode::{OpenCodeProvider, LEGACY_SESSIONS_SQL, SESSIONS_V2_SQL};
pub use provider::{news, rows_to_agents, Agent, CommandSpec, Phase, PromptRequest, PromptResponse, Provider, Row};
