//! Persistent user settings shared between the Rust backend and the webview.

use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PetId {
    #[default]
    Cat,
    Fox,
    Owl,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PaletteId {
    #[default]
    Mochi,
    Ember,
    Moss,
    Slate,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeMode {
    #[default]
    Dark,
    Light,
    System,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum Corner {
    TopLeft,
    TopRight,
    BottomLeft,
    #[default]
    BottomRight,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum OpenTarget {
    #[default]
    OpenCode,
    OpenChamber,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    pub pet: PetId,
    pub palette: PaletteId,
    pub theme: ThemeMode,
    pub corner: Corner,
    pub focus_mode: bool,
    pub hotkey: String,
    pub opencode_bin: Option<String>,
    pub wsl_distro: Option<String>,
    pub open_target: OpenTarget,
    pub reduced_motion: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            pet: PetId::default(),
            palette: PaletteId::default(),
            theme: ThemeMode::default(),
            corner: Corner::default(),
            focus_mode: false,
            hotkey: "CommandOrControl+Shift+Space".to_string(),
            opencode_bin: None,
            wsl_distro: None,
            open_target: OpenTarget::default(),
            reduced_motion: false,
        }
    }
}

impl Settings {
    /// Normalizes blank optional fields and restores default hotkey if cleared.
    pub fn normalized(mut self) -> Self {
        if self.hotkey.trim().is_empty() {
            self.hotkey = Self::default().hotkey;
        }
        self.opencode_bin = self.opencode_bin.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        self.wsl_distro = self.wsl_distro.map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
        self
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_empty_strings() {
        let s = Settings {
            hotkey: "  ".into(),
            opencode_bin: Some("  ".into()),
            wsl_distro: Some(" Ubuntu ".into()),
            ..Default::default()
        }
        .normalized();
        assert_eq!(s.hotkey, "CommandOrControl+Shift+Space");
        assert_eq!(s.opencode_bin, None);
        assert_eq!(s.wsl_distro.as_deref(), Some("Ubuntu"));
    }
}
