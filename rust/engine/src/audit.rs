use std::fs::OpenOptions;
use std::io::Write;
use std::path::PathBuf;

use serde_json::{json, Value};

use crate::crypto::{hmac_hex, sha256_hex, Key};
use crate::store::now;

pub const GENESIS: &str = "genesis";

/// Append-only JSON lines. Each line carries `prev` (SHA-256 of the previous line) and `mac` (HMAC with the
/// audit key). The newest hash ("head") is also kept in the vault, so removing lines from the end shows too.
/// ponytail: one file; rotate monthly (each file starting at the previous head) when it passes ~10 MB.
pub struct Audit {
    path: PathBuf,
    key: Key,
    head: String,
}

pub struct Verify {
    pub entries: usize,
    pub problem: Option<String>,
    pub end_hash: String,
}

fn body(e: &Value) -> String {
    ["ts", "actor", "act", "target", "outcome", "prev"].iter().map(|k| e[*k].as_str().unwrap_or("")).collect::<Vec<_>>().join("\t")
}

pub fn verify(path: &PathBuf, key: &Key, anchored: Option<&str>) -> Verify {
    let text = std::fs::read_to_string(path).unwrap_or_default();
    // New entries always chain from the file's real last line, so a past break stays visible but the log goes on.
    let last = text.lines().last().map(|l| sha256_hex(l.as_bytes())).unwrap_or_else(|| GENESIS.to_string());
    let mut running = GENESIS.to_string();
    let mut entries = 0;
    for (i, line) in text.lines().enumerate() {
        let n = i + 1;
        let Ok(e) = serde_json::from_str::<Value>(line) else {
            return Verify { entries, problem: Some(format!("line {n} is not valid")), end_hash: last };
        };
        if e["prev"].as_str() != Some(&running) {
            return Verify { entries, problem: Some(format!("line {n} does not follow line {}", n - 1)), end_hash: last };
        }
        if e["mac"].as_str() != Some(&hmac_hex(key, body(&e).as_bytes())) {
            return Verify { entries, problem: Some(format!("line {n} was edited")), end_hash: last };
        }
        running = sha256_hex(line.as_bytes());
        entries += 1;
    }
    let problem = match anchored {
        Some(h) if h != running => Some("the end of the log does not match the saved head (lines removed or replaced)".into()),
        None if entries > 0 => Some("the saved head is missing".into()),
        _ => None,
    };
    Verify { entries, problem, end_hash: running }
}

impl Audit {
    /// Continue after `head` (the hash of the file's last line, from `verify`).
    pub fn resume(path: PathBuf, key: Key, head: String) -> Self { Audit { path, key, head } }

    /// Returns the new head. Never pass secrets or chat text.
    pub fn append(&mut self, actor: &str, act: &str, target: &str, outcome: &str) -> Result<String, String> {
        let mut e = json!({"ts": now(), "actor": actor, "act": act, "target": target, "outcome": outcome, "prev": self.head});
        e["mac"] = hmac_hex(&self.key, body(&e).as_bytes()).into();
        let line = e.to_string();
        let mut f = OpenOptions::new().create(true).append(true).open(&self.path).map_err(|x| x.to_string())?;
        writeln!(f, "{line}").map_err(|x| x.to_string())?;
        self.head = sha256_hex(line.as_bytes());
        Ok(self.head.clone())
    }

    /// Newest first.
    pub fn tail(&self, n: usize) -> Vec<Value> {
        let text = std::fs::read_to_string(&self.path).unwrap_or_default();
        text.lines().rev().take(n).filter_map(|l| serde_json::from_str(l).ok()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random;

    fn setup() -> (tempfile::TempDir, PathBuf, Key) {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("a.jsonl");
        (d, p, random())
    }

    #[test]
    fn intact_chain_verifies() {
        let (_d, p, k) = setup();
        let mut a = Audit::resume(p.clone(), k, GENESIS.into());
        a.append("owner", "login", "", "ok").unwrap();
        let head = a.append("owner", "secret.add", "kimi", "ok").unwrap();
        let v = verify(&p, &k, Some(&head));
        assert_eq!((v.entries, v.problem), (2, None));
        assert_eq!(a.tail(1)[0]["act"], "secret.add");
    }

    #[test]
    fn edit_reorder_and_truncate_are_caught() {
        let (_d, p, k) = setup();
        let mut a = Audit::resume(p.clone(), k, GENESIS.into());
        for i in 0..3 { a.append("owner", "act", &i.to_string(), "ok").unwrap(); }
        let head = a.head.clone();
        let orig = std::fs::read_to_string(&p).unwrap();

        std::fs::write(&p, orig.replacen("\"ok\"", "\"refused\"", 1)).unwrap();
        assert!(verify(&p, &k, Some(&head)).problem.unwrap().contains("edited"));

        let lines: Vec<&str> = orig.lines().collect();
        std::fs::write(&p, format!("{}\n{}\n{}\n", lines[1], lines[0], lines[2])).unwrap();
        assert!(verify(&p, &k, Some(&head)).problem.is_some());

        std::fs::write(&p, format!("{}\n{}\n", lines[0], lines[1])).unwrap();
        assert!(verify(&p, &k, Some(&head)).problem.unwrap().contains("saved head"));
    }

    #[test]
    fn forged_mac_without_key_fails() {
        let (_d, p, k) = setup();
        let mut a = Audit::resume(p.clone(), k, GENESIS.into());
        a.append("owner", "x", "", "ok").unwrap();
        let mut forger = Audit::resume(p.clone(), random(), a.head.clone());
        let head = forger.append("owner", "y", "", "ok").unwrap();
        assert!(verify(&p, &k, Some(&head)).problem.unwrap().contains("edited"));
    }
}
