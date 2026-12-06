use std::path::{Component, Path, PathBuf};

use crate::fence::FORBIDDEN_PORTS;
use crate::TEST_VAULT;

pub const APP_PORT: u16 = 4200;

#[derive(Clone, Debug)]
pub struct Config {
    pub port: u16,
    pub host: String,
    pub db: PathBuf,
    pub admin_token_env: String,
    pub local_only: bool,
    pub sit: bool,
    pub react_dist: PathBuf,
    pub ui_dist: PathBuf,
}

/// ~/Library/Application Support/NexusHub-Rust — the app's own data folder.
pub fn default_dir() -> PathBuf {
    PathBuf::from(std::env::var("HOME").unwrap_or_default()).join("Library/Application Support/NexusHub-Rust")
}

fn with_suffix(p: &Path, s: &str) -> PathBuf {
    let mut o = p.as_os_str().to_owned();
    o.push(s);
    o.into()
}

impl Config {
    /// Same variable names the TypeScript server and tests/helpers.ts use.
    pub fn from_env() -> Self {
        let v = |k: &str| std::env::var(k).unwrap_or_default();
        let or = |k: &str, d: PathBuf| if v(k).is_empty() { d } else { PathBuf::from(v(k)) };
        Config {
            port: v("PORT").parse().unwrap_or(APP_PORT),
            host: if v("HOST").is_empty() { "127.0.0.1".into() } else { v("HOST") },
            db: or("NEXUSHUB_DB", default_dir().join("nexushub.db")),
            admin_token_env: v("NEXUSHUB_ADMIN_TOKEN"),
            local_only: v("NEXUSHUB_LOCAL_ONLY") != "false",
            sit: v("NEXUSHUB_SIT") == "true",
            react_dist: or("NEXUSHUB_REACT_DIST", PathBuf::from("web/dist")),
            ui_dist: or("NEXUSHUB_UI_DIST", PathBuf::from("rust/ui/dist")),
        }
    }

    /// Refuse to start rather than touch anything that is not ours.
    pub fn validate(&self) -> Result<(), String> {
        if !matches!(self.host.as_str(), "127.0.0.1" | "localhost" | "::1") {
            return Err(format!("Refusing to start: HOST={} — the Rust app only listens on this Mac (127.0.0.1).", self.host));
        }
        if FORBIDDEN_PORTS.contains(&self.port) {
            return Err(format!("Refusing to start: port {} belongs to the TypeScript app or another copy.", self.port));
        }
        if !TEST_VAULT && self.port != APP_PORT {
            return Err(format!("Refusing to start: the Rust app runs on port {APP_PORT} only."));
        }
        if self.db.components().any(|c| c == Component::ParentDir) {
            return Err("Refusing to start: data path must not contain '..'.".into());
        }
        let mut roots = vec![default_dir()];
        if TEST_VAULT {
            roots.push(std::env::temp_dir());
        }
        if !roots.iter().any(|r| self.db.starts_with(r)) {
            return Err(format!("Refusing to start: data file {} is not in the Rust app's own folder.", self.db.display()));
        }
        Ok(())
    }

    pub fn audit_file(&self) -> PathBuf { with_suffix(&self.db, ".audit.jsonl") }
    pub fn vault_file(&self) -> PathBuf { with_suffix(&self.db, ".vault.json") }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ok_cfg() -> Config {
        let mut c = Config::from_env();
        c.host = "127.0.0.1".into();
        c.port = if TEST_VAULT { 4999 } else { APP_PORT };
        c.db = default_dir().join("nexushub.db");
        c
    }

    #[test]
    fn accepts_own_folder() { assert!(ok_cfg().validate().is_ok()); }

    #[test]
    fn refuses_network_host() {
        let mut c = ok_cfg();
        c.host = "0.0.0.0".into();
        assert!(c.validate().unwrap_err().contains("Refusing to start"));
    }

    #[test]
    fn refuses_typescript_ports() {
        for p in [3200, 2200, 3500, 3501] {
            let mut c = ok_cfg();
            c.port = p;
            assert!(c.validate().is_err(), "{p}");
        }
    }

    #[test]
    fn refuses_foreign_data_folder() {
        let mut c = ok_cfg();
        c.db = "/Users/someone/Claude only/NexusHub/data/nexushub.db".into();
        assert!(c.validate().is_err());
        c.db = default_dir().join("../NexusHub/x.db");
        assert!(c.validate().is_err());
    }
}
