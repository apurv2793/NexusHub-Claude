use std::process::{Command, Output};

/// Programs the engine may start, by absolute path. Part 1 adds ollama/lms; Part 2 the dock's AI CLIs.
pub const ALLOWED: &[(&str, &str)] = &[("git", "/usr/bin/git")];

/// No shell, arguments as a list, clean environment.
pub fn run(name: &str, args: &[&str]) -> Result<Output, String> {
    let path = ALLOWED.iter().find(|(n, _)| *n == name).map(|(_, p)| *p)
        .ok_or_else(|| format!("\"{name}\" is not on the program allow-list"))?;
    Command::new(path)
        .args(args)
        .env_clear()
        .env("PATH", "/usr/bin:/bin")
        .env("HOME", std::env::var("HOME").unwrap_or_default())
        .output()
        .map_err(|e| format!("could not start {name}: {e}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowed_runs_others_refused() {
        assert!(run("git", &["--version"]).unwrap().status.success());
        assert!(run("sh", &["-c", "echo hi"]).is_err());
        assert!(run("/bin/sh", &[]).is_err());
    }
}
