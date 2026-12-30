//! Executes quick prompts against OpenCode (native binary or WSL2 fallback on Windows).

use pet_core::opencode::OpenCodeProvider;
use pet_core::{CommandSpec, PromptRequest, PromptResponse, Provider, Settings};
use std::io::ErrorKind;
use std::process::Command;

pub fn run_prompt(settings: &Settings, req: &PromptRequest) -> PromptResponse {
    let provider = OpenCodeProvider::new(settings.opencode_bin.clone(), settings.wsl_distro.clone(), settings.open_target);

    if cfg!(windows) && settings.wsl_distro.is_some() {
        return exec_spec(&provider, &provider.build_wsl_command(req));
    }

    let native = provider.build_prompt_command(req);
    match run_command(&native) {
        Ok(res) => provider.parse_prompt_output(&res.stdout, &res.stderr, res.ok),
        Err(err) if err.kind() == ErrorKind::NotFound && cfg!(windows) => {
            exec_spec(&provider, &provider.build_wsl_command(req))
        }
        Err(err) => PromptResponse {
            provider: provider.id().into(),
            text: format!("Could not start `{}`: {err}. Install OpenCode or set its path in Settings.", native.program),
            session_id: req.session_id.clone(),
            ok: false,
        },
    }
}

fn exec_spec(provider: &dyn Provider, spec: &CommandSpec) -> PromptResponse {
    match run_command(spec) {
        Ok(res) => provider.parse_prompt_output(&res.stdout, &res.stderr, res.ok),
        Err(err) => PromptResponse {
            provider: provider.id().into(),
            text: format!("Could not start `{}`: {err}", spec.program),
            session_id: None,
            ok: false,
        },
    }
}

struct CmdOutput {
    stdout: String,
    stderr: String,
    ok: bool,
}

fn run_command(spec: &CommandSpec) -> std::io::Result<CmdOutput> {
    let mut cmd = Command::new(&spec.program);
    cmd.args(&spec.args);
    if let Some(cwd) = spec.cwd.as_deref().filter(|s| !s.trim().is_empty()) {
        cmd.current_dir(cwd);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let output = cmd.output()?;
    Ok(CmdOutput {
        stdout: String::from_utf8_lossy(&output.stdout).into_owned(),
        stderr: String::from_utf8_lossy(&output.stderr).into_owned(),
        ok: output.status.success(),
    })
}
