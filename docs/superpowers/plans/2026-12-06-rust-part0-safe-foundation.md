# Rust Part 0 — Safe Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Owner preference (CLAUDE.md): lean execution — apply mechanical steps inline, verify at the checkpoints.

**Goal:** A signed Mac app `NexusHub-Rust.app` whose Rust engine serves 127.0.0.1:4200 with health/auth/JSON-error parity to the TypeScript server, a Keychain vault, encrypted store with per-chat keys, hash-chained audit log, Touch ID gate, network fence, program allow-list, Leptos status/security screens and a React/Rust screen switch.

**Architecture:** Cargo workspace in `rust/`: `engine` (lib + headless bin, axum), `app` (Tauri 2 shell embedding the engine), `ui` (Leptos CSR via trunk, outside the workspace). Tests: `cargo test --features test-vault` for Rust units, and the TypeScript HTTP tests via `NEXUSHUB_ENGINE=rust` for parity.

**Tech Stack:** Rust stable, axum 0.8, tokio, tower-http, rusqlite (bundled), RustCrypto (chacha20poly1305, hkdf, hmac, sha2), reqwest (rustls), security-framework, objc2-local-authentication, Tauri 2, Leptos 0.8, trunk.

Spec: `docs/superpowers/specs/2026-12-06-rust-standalone-app-design.md`.

**Crate API note:** versions come from `cargo add` (latest). Code below targets axum 0.8 / Leptos 0.8 / chacha20poly1305 0.10 / security-framework 3 / objc2 0.6. If a signature differs in the installed version, follow docs.rs for that version and keep the behaviour identical.

---

## File map

| File | Responsibility |
|---|---|
| `rust/Cargo.toml` | workspace (`engine`, `app`; `ui` excluded) |
| `rust/.gitignore` | `target/`, `ui/dist/` |
| `rust/engine/src/config.rs` | env settings, start-up refusals |
| `rust/engine/src/crypto.rs` | seal/open (XChaCha20-Poly1305), derive (HKDF), hashes, constant-time compare |
| `rust/engine/src/store.rs` | SQLite JSON-document tables, every record encrypted |
| `rust/engine/src/vault.rs` | Keychain (app) or file (test-vault) secret storage |
| `rust/engine/src/presence.rs` | Touch ID gate (asker installed by the app) |
| `rust/engine/src/audit.rs` | hash-chained HMAC'd append-only log + verify |
| `rust/engine/src/fence.rs` | outbound allow-list + pinned HTTP client |
| `rust/engine/src/launch.rs` | program allow-list launcher |
| `rust/engine/src/lib.rs` | `Engine` (wires the above), `serve` |
| `rust/engine/src/http.rs` | router, middleware, handlers |
| `rust/engine/src/main.rs` | headless binary |
| `rust/engine/tests/http.rs` | engine HTTP tests |
| `rust/ui/*` | Leptos screens |
| `rust/app/*` | Tauri shell, Touch ID, menu switch |
| `rust/scripts/parity.sh` | parity runs |
| `rust/scripts/build-app.sh` | React dist + Leptos dist + signed .app |
| `tests/helpers.ts` | **only TS edit**: `NEXUSHUB_ENGINE=rust` switch |
| `.githooks/pre-push` | cargo test when `rust/` changed |
| `rust/PARITY.md` | parity table |

Rust-only endpoints live under `/api/v1/rust/*` (no TypeScript twin): `audit`, `audit/verify`, `secrets`, `hosts`, `fence/check`. Plus `/api/v1/auth/once` (one-time sign-in link the app opens).

---

### Task 1: Toolchain and worktree prep

Owner-approved installs only (rustup, wasm target, cargo-installed tauri-cli and trunk). `~/.zshrc` edits are blocked: use `--no-modify-path` and `source ~/.cargo/env` in every shell.

- [ ] **Step 1: Install Rust**

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y --no-modify-path --profile minimal
source ~/.cargo/env && rustc --version && cargo --version
```
Expected: versions print.

- [ ] **Step 2: wasm target + tools** (takes several minutes; run in background)

```bash
source ~/.cargo/env && rustup target add wasm32-unknown-unknown && cargo install --locked trunk && cargo install --locked tauri-cli --version '^2'
```
Expected: `trunk --version`, `cargo tauri --version` print.

- [ ] **Step 3: node_modules links in the worktree** (needed for the TS parity tests and the React build)

```bash
WT=/private/tmp/claude-501/s/451298144468/scratchpad/rust-wt
ln -s "/Users/apurv2793/Claude only/NexusHub/node_modules" "$WT/node_modules"
ln -s "/Users/apurv2793/Claude only/NexusHub/web/node_modules" "$WT/web/node_modules"
```
Never `git add` these links.

---

### Task 2: Workspace + config (start-up refusals)

**Files:** Create `rust/Cargo.toml`, `rust/.gitignore`, `rust/engine/Cargo.toml`, `rust/engine/src/lib.rs`, `rust/engine/src/config.rs`

- [ ] **Step 1: Skeleton**

`rust/Cargo.toml`:
```toml
[workspace]
members = ["engine"]
exclude = ["ui"]
resolver = "2"
```
`rust/.gitignore`:
```
target/
ui/dist/
```
```bash
cd rust && cargo new --lib engine --name nexushub-engine && cd engine
cargo add axum tokio --features tokio/macros,tokio/rt-multi-thread,tokio/net,tokio/sync
cargo add tower --features util && cargo add tower-http --features fs
cargo add serde --features derive && cargo add serde_json
cargo add rusqlite --features bundled
cargo add chacha20poly1305 hkdf hmac sha2 hex base64 getrandom chrono url
cargo add reqwest --no-default-features --features rustls-tls,json
cargo add security-framework
cargo add --dev tempfile
```
Append to `rust/engine/Cargo.toml`:
```toml
[features]
# Test builds only: keys in a file, Touch ID auto-approved. The app refuses to compile with it.
test-vault = []

[[bin]]
name = "nexushub-engine"
path = "src/main.rs"
```

- [ ] **Step 2: Failing tests** — `rust/engine/src/config.rs`:

```rust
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
```
`rust/engine/src/lib.rs` (temporary, grows in Task 8):
```rust
pub mod config;
pub mod fence;

pub const TEST_VAULT: bool = cfg!(feature = "test-vault");
```
`rust/engine/src/fence.rs` (temporary; Task 7 fills it):
```rust
/// Loopback ports of the TypeScript app (3200), its test copy (2200) and another copy (3500/3501): never contacted.
pub const FORBIDDEN_PORTS: &[u16] = &[3200, 2200, 3500, 3501];
```
Delete the `cargo new` sample test in lib.rs if present.

- [ ] **Step 3: Run** `source ~/.cargo/env && cargo test --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault config` — Expected: 4 passed.

- [ ] **Step 4: Commit**

```bash
git add rust/Cargo.toml rust/Cargo.lock rust/.gitignore rust/engine/Cargo.toml rust/engine/src/lib.rs rust/engine/src/config.rs rust/engine/src/fence.rs
git commit -m "rust: workspace + engine config with start-up refusals"
```

---

### Task 3: crypto

**Files:** Create `rust/engine/src/crypto.rs`; add `pub mod crypto;` to lib.rs.

- [ ] **Step 1: Write module with tests**

```rust
use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{XChaCha20Poly1305, XNonce};
use hmac::Mac;
use sha2::{Digest, Sha256};

pub type Key = [u8; 32];

pub fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    getrandom::fill(&mut b).expect("OS random source");
    b
}

/// Encrypt + authenticate. `aad` binds the ciphertext to where it lives (table/id), so it cannot be moved.
pub fn seal(key: &Key, plain: &[u8], aad: &[u8]) -> Vec<u8> {
    let nonce: [u8; 24] = random();
    let ct = XChaCha20Poly1305::new(chacha20poly1305::Key::from_slice(key))
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: plain, aad })
        .expect("encrypt");
    [nonce.as_slice(), &ct].concat()
}

pub fn open(key: &Key, sealed: &[u8], aad: &[u8]) -> Result<Vec<u8>, String> {
    if sealed.len() < 24 {
        return Err("sealed data too short".into());
    }
    let (nonce, ct) = sealed.split_at(24);
    XChaCha20Poly1305::new(chacha20poly1305::Key::from_slice(key))
        .decrypt(XNonce::from_slice(nonce), Payload { msg: ct, aad })
        .map_err(|_| "decrypt failed (wrong key, or the data was changed)".to_string())
}

/// One purpose-specific key from the master key (HKDF-SHA256).
pub fn derive(master: &Key, info: &str) -> Key {
    let mut out = [0u8; 32];
    hkdf::Hkdf::<Sha256>::new(None, master).expand(info.as_bytes(), &mut out).expect("32 bytes is a valid length");
    out
}

pub fn sha256_hex(data: &[u8]) -> String { hex::encode(Sha256::digest(data)) }

pub fn hmac_hex(key: &Key, data: &[u8]) -> String {
    let mut m = hmac::Hmac::<Sha256>::new_from_slice(key).expect("any key length");
    m.update(data);
    hex::encode(m.finalize().into_bytes())
}

/// Constant-time equality (hash first so lengths always match).
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    let (x, y) = (Sha256::digest(a), Sha256::digest(b));
    x.iter().zip(y.iter()).fold(0u8, |acc, (p, q)| acc | (p ^ q)) == 0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip() {
        let k = random::<32>();
        assert_eq!(open(&k, &seal(&k, b"hello", b"t/1"), b"t/1").unwrap(), b"hello");
    }

    #[test]
    fn moved_or_changed_data_fails() {
        let k = random::<32>();
        let mut s = seal(&k, b"hello", b"t/1");
        assert!(open(&k, &s, b"t/2").is_err(), "aad binds location");
        let last = s.len() - 1;
        s[last] ^= 1;
        assert!(open(&k, &s, b"t/1").is_err(), "tamper detected");
        assert!(open(&random::<32>(), &seal(&k, b"x", b""), b"").is_err(), "wrong key");
    }

    #[test]
    fn derive_is_stable_and_separated() {
        let m = random::<32>();
        assert_eq!(derive(&m, "store"), derive(&m, "store"));
        assert_ne!(derive(&m, "store"), derive(&m, "audit"));
    }

    #[test]
    fn ct_eq_works() {
        assert!(ct_eq(b"abc", b"abc"));
        assert!(!ct_eq(b"abc", b"abd"));
        assert!(!ct_eq(b"abc", b"abcd"));
    }
}
```

- [ ] **Step 2: Run** `cargo test ... --features test-vault crypto` — Expected: 4 passed.
- [ ] **Step 3: Commit** `git add rust/engine/src/crypto.rs rust/engine/src/lib.rs && git commit -m "rust: crypto primitives (XChaCha20-Poly1305, HKDF, HMAC)"`

---

### Task 4: Encrypted store

**Files:** Create `rust/engine/src/store.rs`; `pub mod store;` in lib.rs.

- [ ] **Step 1: Module + tests**

```rust
use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::crypto::{open, seal, Key};

/// Part 0 tables. Same layout as server/db.ts (id, data, updated_at) but `data` is sealed.
pub const TABLES: &[&str] = &["settings", "chat_keys", "allowed_hosts", "secrets"];

pub struct Store {
    conn: Mutex<Connection>,
    key: Key,
    pub last_write: Mutex<Option<String>>,
    pub last_error: Mutex<Option<String>>,
}

fn table(t: &str) -> Result<&'static str, String> {
    TABLES.iter().find(|x| **x == t).copied().ok_or_else(|| format!("unknown table {t}"))
}

fn aad(t: &str, id: &str) -> Vec<u8> { format!("{t}/{id}").into_bytes() }

pub fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true) }

impl Store {
    pub fn open(path: &Path, key: Key) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=15000;").map_err(|e| e.to_string())?;
        for t in TABLES {
            conn.execute_batch(&format!(
                "CREATE TABLE IF NOT EXISTS {t} (id TEXT PRIMARY KEY, data BLOB NOT NULL, updated_at TEXT NOT NULL)"
            ))
            .map_err(|e| e.to_string())?;
        }
        Ok(Store { conn: Mutex::new(conn), key, last_write: Mutex::new(None), last_error: Mutex::new(None) })
    }

    fn noted<T>(&self, r: Result<T, String>) -> Result<T, String> {
        match &r {
            Ok(_) => { *self.last_write.lock().unwrap() = Some(now()); *self.last_error.lock().unwrap() = None; }
            Err(e) => *self.last_error.lock().unwrap() = Some(e.clone()),
        }
        r
    }

    pub fn put(&self, t: &str, id: &str, v: &Value) -> Result<(), String> {
        let t = table(t)?;
        let sealed = seal(&self.key, v.to_string().as_bytes(), &aad(t, id));
        let r = self.conn.lock().unwrap()
            .execute(&format!("INSERT OR REPLACE INTO {t} (id, data, updated_at) VALUES (?1, ?2, ?3)"), params![id, sealed, now()])
            .map(|_| ()).map_err(|e| e.to_string());
        self.noted(r)
    }

    pub fn get(&self, t: &str, id: &str) -> Result<Option<Value>, String> {
        let t = table(t)?;
        let row: Option<Vec<u8>> = self.conn.lock().unwrap()
            .query_row(&format!("SELECT data FROM {t} WHERE id = ?1"), params![id], |r| r.get(0))
            .optional().map_err(|e| e.to_string())?;
        row.map(|b| self.decode(t, id, &b)).transpose()
    }

    pub fn list(&self, t: &str) -> Result<Vec<Value>, String> {
        let t = table(t)?;
        let conn = self.conn.lock().unwrap();
        let mut st = conn.prepare(&format!("SELECT id, data FROM {t} ORDER BY id")).map_err(|e| e.to_string())?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))).map_err(|e| e.to_string())?;
        let mut out = vec![];
        for row in rows {
            let (id, b) = row.map_err(|e| e.to_string())?;
            match self.decode(t, &id, &b) {
                Ok(v) => out.push(v),
                Err(e) => eprintln!("[store] skipping row {t}/{id}: {e}"), // one bad row must not hide the rest
            }
        }
        Ok(out)
    }

    pub fn delete(&self, t: &str, id: &str) -> Result<bool, String> {
        let t = table(t)?;
        let r = self.conn.lock().unwrap()
            .execute(&format!("DELETE FROM {t} WHERE id = ?1"), params![id])
            .map(|n| n > 0).map_err(|e| e.to_string());
        self.noted(r)
    }

    fn decode(&self, t: &str, id: &str, b: &[u8]) -> Result<Value, String> {
        let plain = open(&self.key, b, &aad(t, id))?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random;
    use serde_json::json;

    #[test]
    fn roundtrip_list_delete() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(&d.path().join("t.db"), random()).unwrap();
        s.put("settings", "a", &json!({"x": 1})).unwrap();
        assert_eq!(s.get("settings", "a").unwrap(), Some(json!({"x": 1})));
        assert_eq!(s.list("settings").unwrap().len(), 1);
        assert!(s.delete("settings", "a").unwrap());
        assert_eq!(s.get("settings", "a").unwrap(), None);
        assert!(s.last_write.lock().unwrap().is_some());
    }

    #[test]
    fn no_plaintext_on_disk() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("t.db");
        let s = Store::open(&p, random()).unwrap();
        s.put("settings", "a", &json!({"note": "secret-marker-123"})).unwrap();
        for f in [p.clone(), d.path().join("t.db-wal")] {
            if let Ok(bytes) = std::fs::read(&f) {
                assert!(!bytes.windows(17).any(|w| w == b"secret-marker-123"), "{}", f.display());
            }
        }
    }

    #[test]
    fn row_moved_to_other_id_fails() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(&d.path().join("t.db"), random()).unwrap();
        s.put("settings", "a", &json!(1)).unwrap();
        s.conn.lock().unwrap().execute("UPDATE settings SET id = 'b' WHERE id = 'a'", []).unwrap();
        assert!(s.get("settings", "b").is_err());
    }

    #[test]
    fn wrong_key_and_unknown_table() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("t.db");
        Store::open(&p, random()).unwrap().put("settings", "a", &json!(1)).unwrap();
        assert!(Store::open(&p, random()).unwrap().get("settings", "a").is_err());
        assert!(Store::open(&p, random()).unwrap().put("nope; DROP", "a", &json!(1)).is_err());
    }
}
```

- [ ] **Step 2: Run** `cargo test ... store` — Expected: 4 passed.
- [ ] **Step 3: Commit** `git add rust/engine/src/store.rs rust/engine/src/lib.rs && git commit -m "rust: encrypted SQLite store (sealed records bound to table/id)"`

---

### Task 5: Vault + presence

**Files:** Create `rust/engine/src/vault.rs`, `rust/engine/src/presence.rs`; `pub mod vault; pub mod presence;` in lib.rs.

- [ ] **Step 1: vault.rs**

```rust
use std::path::PathBuf;

use crate::crypto::{random, Key};

/// Secrets live in the login Keychain ("this device only, when unlocked").
/// Test builds (feature test-vault) use a 0600 JSON file next to the test DB instead.
pub struct Vault {
    #[allow(dead_code)]
    service: String,
    #[allow(dead_code)]
    file: PathBuf,
}

impl Vault {
    pub fn new(service: &str, file: PathBuf) -> Self { Vault { service: service.into(), file } }

    pub fn get_or_create(&self, name: &str) -> Result<Key, String> {
        if let Some(b) = self.get(name)? {
            return b.try_into().map_err(|_| format!("vault item {name} has the wrong length"));
        }
        let k: Key = random();
        self.set(name, &k)?;
        Ok(k)
    }

    #[cfg(not(feature = "test-vault"))]
    pub fn get(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        use security_framework::passwords::get_generic_password;
        match get_generic_password(&self.service, name) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.code() == -25300 => Ok(None), // errSecItemNotFound
            Err(e) => Err(format!("Keychain read failed: {e}")),
        }
    }

    #[cfg(not(feature = "test-vault"))]
    pub fn set(&self, name: &str, value: &[u8]) -> Result<(), String> {
        use security_framework::access_control::{ProtectionMode, SecAccessControl};
        use security_framework::passwords::{delete_generic_password, set_generic_password_options, PasswordOptions};
        let _ = delete_generic_password(&self.service, name);
        let mut opts = PasswordOptions::new_generic_password(&self.service, name);
        let ac = SecAccessControl::create_with_protection(Some(ProtectionMode::AccessibleWhenUnlockedThisDeviceOnly), 0)
            .map_err(|e| format!("Keychain access control: {e}"))?;
        opts.set_access_control(ac);
        set_generic_password_options(value, opts).map_err(|e| format!("Keychain write failed: {e}"))
    }

    #[cfg(feature = "test-vault")]
    fn read_file(&self) -> serde_json::Map<String, serde_json::Value> {
        std::fs::read(&self.file).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    #[cfg(feature = "test-vault")]
    pub fn get(&self, name: &str) -> Result<Option<Vec<u8>>, String> {
        Ok(self.read_file().get(name).and_then(|v| v.as_str()).and_then(|h| hex::decode(h).ok()))
    }

    #[cfg(feature = "test-vault")]
    pub fn set(&self, name: &str, value: &[u8]) -> Result<(), String> {
        use std::io::Write;
        use std::os::unix::fs::OpenOptionsExt;
        let mut m = self.read_file();
        m.insert(name.into(), hex::encode(value).into());
        let mut f = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600)
            .open(&self.file).map_err(|e| e.to_string())?;
        f.write_all(serde_json::Value::Object(m).to_string().as_bytes()).map_err(|e| e.to_string())
    }
}

#[cfg(all(test, feature = "test-vault"))]
mod tests {
    use super::*;

    #[test]
    fn create_once_then_same_key() {
        let d = tempfile::tempdir().unwrap();
        let v = Vault::new("t", d.path().join("v.json"));
        let a = v.get_or_create("master-key").unwrap();
        assert_eq!(a, v.get_or_create("master-key").unwrap());
        assert_eq!(v.get("missing").unwrap(), None);
    }
}
```

- [ ] **Step 2: presence.rs**

```rust
use std::sync::OnceLock;

/// Asks the owner to confirm in person (Touch ID, password fallback). Installed by the Tauri app.
pub type Asker = Box<dyn Fn(&str) -> bool + Send + Sync>;
static ASKER: OnceLock<Asker> = OnceLock::new();

pub fn set_asker(f: Asker) { let _ = ASKER.set(f); }

/// Blocks a worker thread while the Touch ID sheet is up. No asker (headless engine) = refused.
pub async fn ask(reason: String) -> bool {
    if ASKER.get().is_none() {
        return false;
    }
    tokio::task::spawn_blocking(move || ASKER.get().map(|a| a(&reason)).unwrap_or(false)).await.unwrap_or(false)
}
```
(Test-mode auto-approve lives in `Engine::presence`, Task 8.)

- [ ] **Step 3: Run** `cargo test ... vault` (1 passed) and `cargo build --manifest-path rust/Cargo.toml -p nexushub-engine` (Keychain code compiles without the feature).
- [ ] **Step 4: Commit** `git add rust/engine/src/vault.rs rust/engine/src/presence.rs rust/engine/src/lib.rs rust/engine/Cargo.toml rust/Cargo.lock && git commit -m "rust: Keychain vault (file vault in test builds) + presence gate"`

---

### Task 6: Audit log

**Files:** Create `rust/engine/src/audit.rs`; `pub mod audit;`.

- [ ] **Step 1: Module + tests**

```rust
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
```

- [ ] **Step 2: Run** `cargo test ... audit` — Expected: 3 passed.
- [ ] **Step 3: Commit** `git add rust/engine/src/audit.rs rust/engine/src/lib.rs && git commit -m "rust: hash-chained HMAC audit log with head anchor"`

---

### Task 7: Network fence + program launcher

**Files:** Replace `rust/engine/src/fence.rs`; create `rust/engine/src/launch.rs`; `pub mod launch;`.

- [ ] **Step 1: fence.rs**

```rust
use std::net::{IpAddr, Ipv4Addr, SocketAddr};

use url::{Host, Url};

/// Loopback ports of the TypeScript app (3200), its test copy (2200) and another copy (3500/3501): never contacted.
pub const FORBIDDEN_PORTS: &[u16] = &[3200, 2200, 3500, 3501];

fn tailnet(ip: Ipv4Addr) -> bool { let o = ip.octets(); o[0] == 100 && (64..=127).contains(&o[1]) }

fn private(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v) => v.is_private() || v.is_loopback() || v.is_link_local() || v.is_unspecified() || v.is_broadcast() || tailnet(v),
        IpAddr::V6(v) => {
            let s = v.segments()[0];
            v.is_loopback() || v.is_unspecified() || (s & 0xfe00) == 0xfc00 || (s & 0xffc0) == 0xfe80
        }
    }
}

/// The rule for one resolved address. Allowed: this Mac (except the forbidden ports), the tailnet (419c),
/// and owner-approved hosts that resolve to public addresses (a name pointing inside the network is refused).
pub fn judge(host: &str, addr: SocketAddr, approved: &[String]) -> Result<(), String> {
    let ip = addr.ip();
    if ip.is_loopback() {
        return if FORBIDDEN_PORTS.contains(&addr.port()) {
            Err(format!("port {} on this Mac belongs to the TypeScript app or another copy", addr.port()))
        } else {
            Ok(())
        };
    }
    if let IpAddr::V4(v) = ip { if tailnet(v) { return Ok(()); } }
    if approved.iter().any(|h| h.eq_ignore_ascii_case(host)) && !private(ip) {
        return Ok(());
    }
    Err(format!("{host} ({ip}) is not on the allowed list"))
}

/// Resolve and check every address; returns the address to pin the connection to.
pub async fn resolve(raw: &str, approved: &[String]) -> Result<(Url, SocketAddr), String> {
    let u = Url::parse(raw).map_err(|_| format!("\"{raw}\" is not a valid URL"))?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return Err("only http/https URLs are allowed".into());
    }
    let port = u.port_or_known_default().ok_or("URL has no port")?;
    let (name, addrs): (String, Vec<SocketAddr>) = match u.host() {
        Some(Host::Ipv4(ip)) => (ip.to_string(), vec![SocketAddr::new(ip.into(), port)]),
        Some(Host::Ipv6(ip)) => (ip.to_string(), vec![SocketAddr::new(ip.into(), port)]),
        Some(Host::Domain(d)) => (d.to_string(), tokio::net::lookup_host((d, port)).await.map_err(|e| format!("cannot resolve {d}: {e}"))?.collect()),
        None => return Err("URL has no host".into()),
    };
    let first = *addrs.first().ok_or("name resolved to nothing")?;
    for a in &addrs { judge(&name, *a, approved)?; }
    Ok((u, first))
}

/// The only way the engine makes outbound HTTP: checked, pinned to the checked address, no proxy, no redirects.
pub async fn client_for(raw: &str, approved: &[String]) -> Result<(reqwest::Client, Url), String> {
    let (u, addr) = resolve(raw, approved).await?;
    let c = reqwest::Client::builder()
        .resolve(u.host_str().unwrap_or_default(), addr)
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .build()
        .map_err(|e| e.to_string())?;
    Ok((c, u))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn a(s: &str) -> SocketAddr { s.parse().unwrap() }

    #[test]
    fn rules() {
        let none: Vec<String> = vec![];
        assert!(judge("127.0.0.1", a("127.0.0.1:11434"), &none).is_ok(), "Mac Ollama");
        assert!(judge("127.0.0.1", a("127.0.0.1:1234"), &none).is_ok(), "LM Studio");
        assert!(judge("127.0.0.1", a("127.0.0.1:3200"), &none).is_err(), "live TS app");
        assert!(judge("127.0.0.1", a("127.0.0.1:2200"), &none).is_err(), "TS test copy");
        assert!(judge("100.101.1.2", a("100.101.1.2:11434"), &none).is_ok(), "419c tailnet");
        assert!(judge("10.0.0.5", a("10.0.0.5:80"), &none).is_err(), "LAN");
        assert!(judge("169.254.169.254", a("169.254.169.254:80"), &none).is_err(), "metadata");
        assert!(judge("example.com", a("93.184.216.34:443"), &none).is_err(), "not approved");
        let ok = vec!["example.com".to_string()];
        assert!(judge("Example.com", a("93.184.216.34:443"), &ok).is_ok(), "approved");
        assert!(judge("example.com", a("192.168.1.1:443"), &ok).is_err(), "approved name pointing inside");
    }

    #[tokio::test]
    async fn resolve_checks() {
        assert!(resolve("ftp://127.0.0.1/", &[]).await.is_err());
        assert!(resolve("not a url", &[]).await.is_err());
        assert!(resolve("http://127.0.0.1:9/x", &[]).await.is_ok());
        assert!(resolve("http://8.8.8.8/", &[]).await.is_err());
        assert!(client_for("http://10.1.1.1/", &[]).await.is_err());
    }
}
```

- [ ] **Step 2: launch.rs**

```rust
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
```
Add tokio `macros`/`rt` already present; `#[tokio::test]` works.

- [ ] **Step 3: Run** `cargo test ... fence launch` — Expected: 3 passed.
- [ ] **Step 4: Commit** `git add rust/engine/src/fence.rs rust/engine/src/launch.rs rust/engine/src/lib.rs && git commit -m "rust: network fence (pinned client) + program allow-list"`

---

### Task 8: Engine, HTTP server, headless binary

**Files:** Replace `rust/engine/src/lib.rs`; create `rust/engine/src/http.rs`, `rust/engine/src/main.rs`, `rust/engine/tests/http.rs`.

- [ ] **Step 1: lib.rs**

```rust
pub mod audit;
pub mod config;
pub mod crypto;
pub mod fence;
pub mod http;
pub mod launch;
pub mod presence;
pub mod store;
pub mod vault;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::http::HeaderValue;
use serde_json::json;

use config::Config;
use crypto::{ct_eq, derive, open, random, seal, Key};

pub const TEST_VAULT: bool = cfg!(feature = "test-vault");
pub const KEYCHAIN_SERVICE: &str = "NexusHub-Rust";

pub struct Engine {
    pub cfg: Config,
    pub store: store::Store,
    pub vault: vault::Vault,
    token: String,
    wrap_key: Key,
    audit: Mutex<audit::Audit>,
    pub audit_key: Key,
    pub audit_problem: Mutex<Option<String>>,
    once: Mutex<Option<(String, Instant)>>,
    pub csp: HeaderValue,
    /// Test builds only: make the next presence checks refuse.
    pub presence_deny: AtomicBool,
}

impl Engine {
    pub fn open(cfg: Config) -> Result<Arc<Self>, String> {
        cfg.validate()?;
        if let Some(dir) = cfg.db.parent() {
            use std::os::unix::fs::DirBuilderExt;
            std::fs::DirBuilder::new().recursive(true).mode(0o700).create(dir).map_err(|e| e.to_string())?;
        }
        let vault = vault::Vault::new(KEYCHAIN_SERVICE, cfg.vault_file());
        let master = vault.get_or_create("master-key")?;
        let store = store::Store::open(&cfg.db, derive(&master, "store"))?;
        let token = if TEST_VAULT && !cfg.admin_token_env.is_empty() {
            cfg.admin_token_env.clone()
        } else {
            hex::encode(vault.get_or_create("admin-token")?) // the app never takes its token from the environment
        };
        let audit_key = derive(&master, "audit");
        let anchored = vault.get("audit-head")?.map(|b| String::from_utf8_lossy(&b).into_owned());
        let check = audit::verify(&cfg.audit_file(), &audit_key, anchored.as_deref());
        let csp = http::csp(&cfg.ui_dist);
        let e = Arc::new(Engine {
            audit: Mutex::new(audit::Audit::resume(cfg.audit_file(), audit_key, check.end_hash.clone())),
            audit_problem: Mutex::new(check.problem.clone()),
            cfg, store, vault, token, audit_key,
            wrap_key: derive(&master, "chat-wrap"),
            once: Mutex::new(None),
            csp,
            presence_deny: AtomicBool::new(false),
        });
        let outcome = match &check.problem { None => "ok".to_string(), Some(p) => format!("audit log changed: {p}") };
        e.audit("engine.start", "", &outcome);
        Ok(e)
    }

    pub fn actor(&self) -> &'static str { if TEST_VAULT { "test" } else { "owner" } }

    /// Never pass secrets or chat text.
    pub fn audit(&self, act: &str, target: &str, outcome: &str) {
        let mut a = self.audit.lock().unwrap();
        match a.append(self.actor(), act, target, outcome) {
            Ok(head) => { if let Err(err) = self.vault.set("audit-head", head.as_bytes()) { eprintln!("[audit] head not saved: {err}"); } }
            Err(err) => eprintln!("[audit] append failed: {err}"),
        }
    }

    pub fn audit_tail(&self, n: usize) -> Vec<serde_json::Value> { self.audit.lock().unwrap().tail(n) }

    pub fn token_ok(&self, t: &str) -> bool { !t.is_empty() && ct_eq(t.as_bytes(), self.token.as_bytes()) }
    pub fn token(&self) -> &str { &self.token }

    /// One-time sign-in code for the app window: single use, 30 seconds.
    pub fn mint_once(&self) -> String {
        let c = hex::encode(random::<16>());
        *self.once.lock().unwrap() = Some((c.clone(), Instant::now()));
        c
    }

    pub fn take_once(&self, code: &str) -> bool {
        let mut g = self.once.lock().unwrap();
        let ok = matches!(&*g, Some((c, t)) if ct_eq(c.as_bytes(), code.as_bytes()) && t.elapsed() < Duration::from_secs(30));
        if ok { *g = None; }
        ok
    }

    /// Touch ID for a risky act. Test builds approve unless `presence_deny` is set.
    pub async fn presence(&self, reason: &str) -> bool {
        let ok = if TEST_VAULT { !self.presence_deny.load(Ordering::SeqCst) } else { presence::ask(reason.to_string()).await };
        if !ok { self.audit("presence", reason, "refused"); }
        ok
    }

    /// One random key per chat, stored wrapped by the master-derived wrap key.
    pub fn chat_key(&self, chat_id: &str) -> Result<Key, String> {
        let aad = format!("chat-key:{chat_id}");
        if let Some(v) = self.store.get("chat_keys", chat_id)? {
            let sealed = hex::decode(v["wrapped"].as_str().unwrap_or_default()).map_err(|e| e.to_string())?;
            return open(&self.wrap_key, &sealed, aad.as_bytes())?.try_into().map_err(|_| "bad chat key".to_string());
        }
        let k: Key = random();
        self.store.put("chat_keys", chat_id, &json!({"wrapped": hex::encode(seal(&self.wrap_key, &k, aad.as_bytes()))}))?;
        Ok(k)
    }

    pub fn approved_hosts(&self) -> Vec<String> {
        self.store.list("allowed_hosts").unwrap_or_default().iter().filter_map(|v| v["host"].as_str().map(String::from)).collect()
    }
}

pub async fn serve(e: Arc<Engine>, l: tokio::net::TcpListener) -> std::io::Result<()> {
    axum::serve(l, http::router(e)).await
}
```

- [ ] **Step 2: http.rs**

```rust
use std::collections::HashMap;
use std::path::Path;
use std::sync::Arc;

use axum::body::{Body, Bytes};
use axum::extract::{Query, Request, State};
use axum::http::{header, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Redirect, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use base64::Engine as _;
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use tower::ServiceExt;
use tower_http::services::{ServeDir, ServeFile};

use crate::{fence, store::now, Engine};

type S = State<Arc<Engine>>;

const PUBLIC: &[&str] = &[
    "/api/v1/system/health", "/api/v1/auth/status", "/api/v1/auth/login", "/api/v1/auth/logout", "/api/v1/auth/once",
];

fn err(code: StatusCode, msg: &str) -> Response { (code, Json(json!({"error": msg}))).into_response() }
fn is_under(p: &str, root: &str) -> bool { p == root || p.starts_with(&format!("{root}/")) }

pub fn router(e: Arc<Engine>) -> Router {
    let ui = e.cfg.ui_dist.clone();
    Router::new()
        .route("/api/v1/system/health", get(health))
        .route("/api/v1/auth/status", get(auth_status))
        .route("/api/v1/auth/login", post(login))
        .route("/api/v1/auth/logout", post(logout))
        .route("/api/v1/auth/once", get(once))
        .route("/api/v1/rust/audit", get(audit_tail))
        .route("/api/v1/rust/audit/verify", get(audit_verify))
        .route("/api/v1/rust/secrets", get(secret_names).post(secret_add))
        .route("/api/v1/rust/hosts", get(hosts).post(host_add))
        .route("/api/v1/rust/fence/check", post(fence_check))
        .nest_service("/r", ServeDir::new(&ui).fallback(ServeFile::new(ui.join("index.html"))))
        .fallback(fallback)
        // Last added runs first: guard → json → cors(/v1) → auth → handler (same order as server/index.ts).
        .layer(middleware::from_fn_with_state(e.clone(), auth))
        .layer(middleware::from_fn(cors_v1))
        .layer(middleware::from_fn(json_guard))
        .layer(middleware::from_fn_with_state(e.clone(), guard))
        .with_state(e)
}

/// CSP for every response; inline scripts (trunk's wasm loader) allowed by hash only.
pub fn csp(ui_dist: &Path) -> HeaderValue {
    let html = std::fs::read_to_string(ui_dist.join("index.html")).unwrap_or_default();
    let hashes = inline_script_hashes(&html).join(" ");
    HeaderValue::from_str(&format!(
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' {hashes}; style-src 'self' 'unsafe-inline'; \
         img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
    ))
    .expect("ascii CSP")
}

pub fn inline_script_hashes(html: &str) -> Vec<String> {
    let mut out = vec![];
    let mut rest = html;
    while let Some(i) = rest.find("<script") {
        let after = &rest[i..];
        let Some(gt) = after.find('>') else { break };
        let inner = &after[gt + 1..];
        let Some(end) = inner.find("</script>") else { break };
        let code = &inner[..end];
        if !code.trim().is_empty() {
            out.push(format!("'sha256-{}'", base64::engine::general_purpose::STANDARD.encode(Sha256::digest(code.as_bytes()))));
        }
        rest = &inner[end..];
    }
    out
}

/// T1: only our own Host; no cross-site callers on /api.
async fn guard(State(e): S, req: Request, next: Next) -> Response {
    let port = e.cfg.port;
    let host = req.headers().get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or("");
    if host != format!("127.0.0.1:{port}") && host != format!("localhost:{port}") {
        return err(StatusCode::FORBIDDEN, "Wrong Host header: this app only answers as 127.0.0.1");
    }
    if is_under(req.uri().path(), "/api") {
        if let Some(o) = req.headers().get(header::ORIGIN).and_then(|h| h.to_str().ok()) {
            if o != format!("http://127.0.0.1:{port}") && o != format!("http://localhost:{port}") {
                return err(StatusCode::FORBIDDEN, "Cross-site request refused");
            }
        }
    }
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    h.insert(header::CONTENT_SECURITY_POLICY, e.csp.clone());
    h.insert(header::X_CONTENT_TYPE_OPTIONS, HeaderValue::from_static("nosniff"));
    h.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    h.insert(header::REFERRER_POLICY, HeaderValue::from_static("no-referrer"));
    res
}

/// Like express.json(): bad JSON → JSON 400 before any route (and before auth). 1 MB limit.
/// ponytail: Part 2 adds the larger limit for /v1/chat/completions (LOCAL_CHAT_BODY_LIMIT).
async fn json_guard(req: Request, next: Next) -> Response {
    let is_json = req.headers().get(header::CONTENT_TYPE).and_then(|v| v.to_str().ok()).is_some_and(|v| v.starts_with("application/json"));
    if !is_json {
        return next.run(req).await;
    }
    let (parts, body) = req.into_parts();
    let Ok(bytes) = axum::body::to_bytes(body, 1 << 20).await else {
        return err(StatusCode::PAYLOAD_TOO_LARGE, "request entity too large");
    };
    if !bytes.is_empty() {
        if let Err(e) = serde_json::from_slice::<serde::de::IgnoredAny>(&bytes) {
            return err(StatusCode::BAD_REQUEST, &format!("Invalid JSON body: {e}"));
        }
    }
    next.run(Request::from_parts(parts, Body::from(bytes))).await
}

/// CORS only for the published surface (/v1), as in server/index.ts.
async fn cors_v1(req: Request, next: Next) -> Response {
    if !is_under(req.uri().path(), "/v1") {
        return next.run(req).await;
    }
    let mut res = if req.method() == Method::OPTIONS { StatusCode::OK.into_response() } else { next.run(req).await };
    let h = res.headers_mut();
    h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
    h.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET, POST, OPTIONS"));
    h.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("Origin, X-Requested-With, Content-Type, Accept, Authorization, X-Api-Key"));
    res
}

fn presented(req: &Request) -> String {
    if let Some(b) = req.headers().get(header::AUTHORIZATION).and_then(|h| h.to_str().ok()).and_then(|h| h.strip_prefix("Bearer ")) {
        return b.to_string();
    }
    let cookies = req.headers().get(header::COOKIE).and_then(|h| h.to_str().ok()).unwrap_or("");
    cookies.split(';').filter_map(|p| p.trim().strip_prefix("nx_admin=")).next().unwrap_or("").to_string()
}

async fn auth(State(e): S, req: Request, next: Next) -> Response {
    let p = req.uri().path();
    if !is_under(p, "/api") || PUBLIC.contains(&p) || e.token_ok(&presented(&req)) {
        return next.run(req).await;
    }
    (StatusCode::UNAUTHORIZED, Json(json!({"error": "Admin token required", "code": "admin_auth_required"}))).into_response()
}

fn cookie(v: &str, max_age: u32) -> String { format!("nx_admin={v}; HttpOnly; SameSite=Strict; Path=/api; Max-Age={max_age}") }

async fn health(State(e): S) -> Response {
    let last_error = e.store.last_error.lock().unwrap().clone();
    let problem = e.audit_problem.lock().unwrap().clone();
    let body = json!({
        "status": if last_error.is_some() { "degraded" } else { "ok" },
        "engine": "rust",
        "version": env!("CARGO_PKG_VERSION"),
        "commit": null,
        // Nothing runs yet in Part 0: these are true zeros, not placeholders.
        "busy": {"serviceCalls": 0, "debates": 0, "exams": 0, "chatTurns": 0, "ownerTurns": 0, "dockTurns": 0, "productSessions": 0},
        "draining": false,
        "persistence": {"lastPersistAt": e.store.last_write.lock().unwrap().clone(), "lastPersistError": last_error},
        "localOnly": e.cfg.local_only,
        "env": if e.cfg.sit { "sit" } else { "prod" },
        "audit": {"ok": problem.is_none(), "problem": problem},
    });
    (if last_error.is_some() { StatusCode::SERVICE_UNAVAILABLE } else { StatusCode::OK }, Json(body)).into_response()
}

async fn auth_status(State(e): S, req: Request) -> Response {
    Json(json!({"authRequired": true, "authenticated": e.token_ok(&presented(&req))})).into_response()
}

fn field(b: &Bytes, k: &str) -> String {
    serde_json::from_slice::<Value>(b).ok().and_then(|v| v.get(k).and_then(|t| t.as_str()).map(String::from)).unwrap_or_default()
}

async fn login(State(e): S, b: Bytes) -> Response {
    let token = field(&b, "token");
    if !e.token_ok(&token) {
        e.audit("login", "", "refused");
        return err(StatusCode::UNAUTHORIZED, "Invalid admin token");
    }
    e.audit("login", "", "ok");
    ([(header::SET_COOKIE, cookie(&token, 2_592_000))], Json(json!({"authenticated": true}))).into_response()
}

async fn logout() -> Response {
    ([(header::SET_COOKIE, cookie("", 0))], Json(json!({"authenticated": false}))).into_response()
}

async fn once(State(e): S, Query(q): Query<HashMap<String, String>>) -> Response {
    let next = if q.get("next").map(String::as_str) == Some("/r/") { "/r/" } else { "/" };
    if !e.take_once(q.get("code").map(String::as_str).unwrap_or("")) {
        e.audit("login.once", "", "refused");
        return err(StatusCode::UNAUTHORIZED, "This sign-in link has expired. Reopen the app.");
    }
    e.audit("login.once", "", "ok");
    ([(header::SET_COOKIE, cookie(e.token(), 2_592_000))], Redirect::to(next)).into_response()
}

async fn audit_tail(State(e): S) -> Response { Json(json!({"entries": e.audit_tail(200)})).into_response() }

async fn audit_verify(State(e): S) -> Response {
    let head = e.vault.get("audit-head").ok().flatten().map(|b| String::from_utf8_lossy(&b).into_owned());
    let v = crate::audit::verify(&e.cfg.audit_file(), &e.audit_key, head.as_deref());
    Json(json!({"ok": v.problem.is_none(), "entries": v.entries, "problem": v.problem})).into_response()
}

fn valid_name(n: &str) -> bool {
    !n.is_empty() && n.len() <= 64 && n.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

async fn secret_names(State(e): S) -> Response {
    let names: Vec<Value> = e.store.list("secrets").unwrap_or_default().into_iter().map(|v| v["name"].clone()).collect();
    Json(json!({"names": names})).into_response()
}

/// Saves a key in the Keychain after Touch ID. The value is never returned, logged or stored in the database.
async fn secret_add(State(e): S, b: Bytes) -> Response {
    let (name, value) = (field(&b, "name").trim().to_string(), field(&b, "value"));
    if !valid_name(&name) || value.is_empty() {
        return err(StatusCode::BAD_REQUEST, "name (letters, digits, - _ .) and value are required");
    }
    if !e.presence(&format!("save the key \"{name}\"")).await {
        return err(StatusCode::FORBIDDEN, "Touch ID was not given");
    }
    if let Err(m) = e.vault.set(&format!("secret:{name}"), value.as_bytes()) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, &m);
    }
    if let Err(m) = e.store.put("secrets", &name, &json!({"name": name, "addedAt": now()})) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, &m);
    }
    e.audit("secret.add", &name, "ok");
    (StatusCode::CREATED, Json(json!({"name": name}))).into_response()
}

async fn hosts(State(e): S) -> Response { Json(json!({"hosts": e.approved_hosts()})).into_response() }

async fn host_add(State(e): S, b: Bytes) -> Response {
    let host = field(&b, "host").trim().to_ascii_lowercase();
    if host.is_empty() || !host.chars().all(|c| c.is_ascii_alphanumeric() || ".-".contains(c)) {
        return err(StatusCode::BAD_REQUEST, "host must be a plain host name, e.g. api.example.com");
    }
    if !e.presence(&format!("allow the app to reach {host}")).await {
        return err(StatusCode::FORBIDDEN, "Touch ID was not given");
    }
    if let Err(m) = e.store.put("allowed_hosts", &host, &json!({"host": host, "addedAt": now()})) {
        return err(StatusCode::INTERNAL_SERVER_ERROR, &m);
    }
    e.audit("host.add", &host, "ok");
    (StatusCode::CREATED, Json(json!({"host": host}))).into_response()
}

/// Dry check for the security page: would the fence let this URL through?
async fn fence_check(State(e): S, b: Bytes) -> Response {
    match fence::resolve(&field(&b, "url"), &e.approved_hosts()).await {
        Ok((_, addr)) => Json(json!({"allowed": true, "address": addr.to_string()})).into_response(),
        Err(reason) => Json(json!({"allowed": false, "reason": reason})).into_response(),
    }
}

/// Unknown /api and /v1 paths: JSON 404 (as server/index.ts). Everything else: the React build, SPA fallback.
async fn fallback(State(e): S, req: Request) -> Response {
    let p = req.uri().path();
    if is_under(p, "/api") || is_under(p, "/v1") {
        return err(StatusCode::NOT_FOUND, "Not found");
    }
    let dir = &e.cfg.react_dist;
    match ServeDir::new(dir).fallback(ServeFile::new(dir.join("index.html"))).oneshot(req).await {
        Ok(r) => r.into_response(),
        Err(never) => match never {},
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn hashes_only_inline_scripts() {
        let h = super::inline_script_hashes(r#"<script src="a.js"></script><script type="module">import x</script>"#);
        assert_eq!(h.len(), 1);
        assert!(h[0].starts_with("'sha256-"));
    }
}
```

- [ ] **Step 3: main.rs**

```rust
use nexushub_engine::{config::Config, serve, Engine};

#[tokio::main]
async fn main() {
    let cfg = Config::from_env();
    let (host, port) = (cfg.host.clone(), cfg.port);
    let engine = Engine::open(cfg).unwrap_or_else(|m| { eprintln!("{m}"); std::process::exit(1) });
    let l = tokio::net::TcpListener::bind((host.as_str(), port)).await
        .unwrap_or_else(|e| { eprintln!("cannot listen on {host}:{port}: {e}"); std::process::exit(1) });
    println!("NexusHub Rust engine on http://{host}:{port}");
    serve(engine, l).await.expect("server stopped");
}
```

- [ ] **Step 4: Integration tests** — `rust/engine/tests/http.rs`

```rust
#![cfg(feature = "test-vault")]

use std::sync::atomic::Ordering;
use std::sync::Arc;

use nexushub_engine::{config::Config, serve, Engine};
use reqwest::{header, redirect::Policy, Client, StatusCode};
use serde_json::{json, Value};

const TOKEN: &str = "t-admin";

async fn boot(dir: &std::path::Path) -> (String, Arc<Engine>) {
    let l = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
    let mut cfg = Config::from_env();
    cfg.host = "127.0.0.1".into();
    cfg.port = l.local_addr().unwrap().port();
    cfg.db = dir.join("t.db");
    cfg.admin_token_env = TOKEN.into();
    cfg.ui_dist = dir.join("no-ui");
    cfg.react_dist = dir.join("no-react");
    let e = Engine::open(cfg).unwrap();
    let base = format!("http://127.0.0.1:{}", e.cfg.port);
    tokio::spawn(serve(e.clone(), l));
    (base, e)
}

fn c() -> Client { Client::builder().redirect(Policy::none()).build().unwrap() }

#[tokio::test]
async fn health_auth_errors_and_headers() {
    let d = tempfile::tempdir().unwrap();
    let (b, _) = boot(d.path()).await;
    let h: Value = c().get(format!("{b}/api/v1/system/health")).send().await.unwrap().json().await.unwrap();
    assert_eq!((h["status"].as_str(), h["engine"].as_str(), h["audit"]["ok"].as_bool()), (Some("ok"), Some("rust"), Some(true)));

    let r = c().get(format!("{b}/api/v1/rust/secrets")).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    let r = c().get(format!("{b}/api/v1/rust/secrets")).bearer_auth(TOKEN).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::OK);
    assert!(r.headers()[header::CONTENT_SECURITY_POLICY].to_str().unwrap().contains("default-src 'self'"));

    let r = c().get(format!("{b}/api/v1/nope")).bearer_auth(TOKEN).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::NOT_FOUND);
    let r = c().get(format!("{b}/v1/nope")).send().await.unwrap();
    assert_eq!((r.status(), r.headers()["access-control-allow-origin"].to_str().unwrap()), (StatusCode::NOT_FOUND, "*"));

    let r = c().post(format!("{b}/api/v1/anything")).header(header::CONTENT_TYPE, "application/json").body("{bad").send().await.unwrap();
    assert_eq!(r.status(), StatusCode::BAD_REQUEST);
}

#[tokio::test]
async fn dns_rebinding_and_cross_site_refused() {
    let d = tempfile::tempdir().unwrap();
    let (b, _) = boot(d.path()).await;
    let r = c().get(format!("{b}/api/v1/system/health")).header(header::HOST, "evil.example:80").send().await.unwrap();
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
    let r = c().get(format!("{b}/api/v1/rust/secrets")).bearer_auth(TOKEN).header(header::ORIGIN, "https://evil.example").send().await.unwrap();
    assert_eq!(r.status(), StatusCode::FORBIDDEN);
}

#[tokio::test]
async fn login_cookie_and_one_time_link() {
    let d = tempfile::tempdir().unwrap();
    let (b, e) = boot(d.path()).await;
    let r = c().post(format!("{b}/api/v1/auth/login")).json(&json!({"token": "wrong"})).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED);
    let r = c().post(format!("{b}/api/v1/auth/login")).json(&json!({"token": TOKEN})).send().await.unwrap();
    let sc = r.headers()[header::SET_COOKIE].to_str().unwrap().to_string();
    assert!(sc.contains("HttpOnly") && sc.contains("SameSite=Strict"));
    let r = c().get(format!("{b}/api/v1/rust/secrets")).header(header::COOKIE, sc.split(';').next().unwrap()).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::OK);

    let code = e.mint_once();
    let r = c().get(format!("{b}/api/v1/auth/once?code={code}&next=/r/")).send().await.unwrap();
    assert!(r.status().is_redirection());
    assert_eq!(r.headers()[header::LOCATION], "/r/");
    let r = c().get(format!("{b}/api/v1/auth/once?code={code}")).send().await.unwrap();
    assert_eq!(r.status(), StatusCode::UNAUTHORIZED, "single use");
}

#[tokio::test]
async fn secrets_need_presence_and_never_leak() {
    let d = tempfile::tempdir().unwrap();
    let (b, e) = boot(d.path()).await;
    let add = |v: &'static str| c().post(format!("{b}/api/v1/rust/secrets")).bearer_auth(TOKEN).json(&json!({"name": "kimi", "value": v})).send();

    e.presence_deny.store(true, Ordering::SeqCst);
    assert_eq!(add("sk-denied-1").await.unwrap().status(), StatusCode::FORBIDDEN);
    e.presence_deny.store(false, Ordering::SeqCst);
    let r = add("sk-secret-777").await.unwrap();
    assert_eq!(r.status(), StatusCode::CREATED);
    assert!(!r.text().await.unwrap().contains("sk-secret-777"));

    let names = c().get(format!("{b}/api/v1/rust/secrets")).bearer_auth(TOKEN).send().await.unwrap().text().await.unwrap();
    assert!(names.contains("kimi") && !names.contains("sk-secret-777"));
    let audit = c().get(format!("{b}/api/v1/rust/audit")).bearer_auth(TOKEN).send().await.unwrap().text().await.unwrap();
    assert!(audit.contains("secret.add") && audit.contains("refused") && !audit.contains("sk-"));
    assert!(!std::fs::read(d.path().join("t.db")).unwrap().windows(13).any(|w| w == b"sk-secret-777"));
}

#[tokio::test]
async fn audit_tamper_shows_after_restart() {
    let d = tempfile::tempdir().unwrap();
    let (_, e) = boot(d.path()).await;
    e.audit("x", "", "ok");
    let f = e.cfg.audit_file();
    drop(e);
    let text = std::fs::read_to_string(&f).unwrap();
    std::fs::write(&f, text.replacen("\"ok\"", "\"refused\"", 1)).unwrap();
    let (b, _) = boot(d.path()).await;
    let h: Value = c().get(format!("{b}/api/v1/system/health")).send().await.unwrap().json().await.unwrap();
    assert_eq!(h["audit"]["ok"], json!(false));
}

#[tokio::test]
async fn chat_keys_are_per_chat_and_survive_restart() {
    let d = tempfile::tempdir().unwrap();
    let (_, e) = boot(d.path()).await;
    let (a, b2) = (e.chat_key("chat-a").unwrap(), e.chat_key("chat-b").unwrap());
    assert_ne!(a, b2);
    assert_eq!(a, e.chat_key("chat-a").unwrap());
    drop(e);
    let (_, e) = boot(d.path()).await;
    assert_eq!(a, e.chat_key("chat-a").unwrap());
}

#[tokio::test]
async fn fence_check_endpoint() {
    let d = tempfile::tempdir().unwrap();
    let (b, _) = boot(d.path()).await;
    let r: Value = c().post(format!("{b}/api/v1/rust/fence/check")).bearer_auth(TOKEN).json(&json!({"url": "http://10.0.0.1/"})).send().await.unwrap().json().await.unwrap();
    assert_eq!(r["allowed"], json!(false));
    let r: Value = c().post(format!("{b}/api/v1/rust/fence/check")).bearer_auth(TOKEN).json(&json!({"url": "http://127.0.0.1:11434/"})).send().await.unwrap().json().await.unwrap();
    assert_eq!(r["allowed"], json!(true));
}
```
Note `drop(e)` with a running server task: the task holds its own Arc; reopening the same DB in-process is fine for SQLite (WAL). Add `reqwest` to dev-deps with `json` if `cargo add` put it only in deps (it is already a dependency; dev-tests can use it).

- [ ] **Step 5: Run** `cargo test --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault` — Expected: all pass (≈ 24 tests). Also `cargo build ... -p nexushub-engine` (no feature) compiles.
- [ ] **Step 6: Commit**

```bash
git add rust/engine/src/lib.rs rust/engine/src/http.rs rust/engine/src/main.rs rust/engine/tests/http.rs rust/engine/Cargo.toml rust/Cargo.lock
git commit -m "rust: engine HTTP server (health, auth, JSON errors, CSP, vault/audit/fence endpoints)"
```

---

### Task 9: Parity switch, parity script, pre-push

**Files:** Modify `tests/helpers.ts` (spawn line only); create `rust/scripts/parity.sh`; modify `.githooks/pre-push`.

- [ ] **Step 1: helpers.ts switch** — replace the `child = spawn('npx', ['tsx', 'server/index.ts'], {` line with:

```ts
      // NEXUSHUB_ENGINE=rust: the same tests against the Rust engine (rust/PARITY.md). Build it first: rust/scripts/parity.sh.
      const rust = process.env.NEXUSHUB_ENGINE === 'rust';
      child = spawn(rust ? path.join(process.cwd(), 'rust/target/debug/nexushub-engine') : 'npx', rust ? [] : ['tsx', 'server/index.ts'], {
```

- [ ] **Step 2: parity.sh**

```bash
#!/bin/bash
# Runs a part's parity tests (existing TypeScript HTTP tests) against the Rust engine.
# Usage: rust/scripts/parity.sh 0     (from the repo root)
set -euo pipefail
cd "$(dirname "$0")/../.."
source ~/.cargo/env
cargo build --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault
case "${1:-0}" in
  0) NEXUSHUB_ENGINE=rust npx tsx --test \
       --test-name-pattern='S1: /api rejects requests without the admin token|O4: health is public JSON|O4: malformed JSON body|Kimi stays off when NEXUSHUB_LOCAL_ONLY' \
       tests/security.test.ts tests/safety.test.ts ;;
  *) echo "no parity list for part $1 yet"; exit 2 ;;
esac
```
`chmod +x rust/scripts/parity.sh`.

- [ ] **Step 3: Run parity, both engines**

```bash
rust/scripts/parity.sh 0
npx tsx --test --test-name-pattern='S1: /api rejects requests without the admin token|O4: health is public JSON|O4: malformed JSON body|Kimi stays off when NEXUSHUB_LOCAL_ONLY' tests/security.test.ts tests/safety.test.ts
```
Expected: 4 pass / 0 fail on each (others in those files are skipped by the pattern). If a Rust run fails, fix the engine, not the test.

- [ ] **Step 4: pre-push** — in `.githooks/pre-push`, after the `changed=` line insert:

```bash
# Rust work: run its unit tests when rust/ changed (local only; never on CI runners).
if echo "$changed" | grep -q '^rust/'; then
  (source ~/.cargo/env && cargo test --manifest-path rust/Cargo.toml -p nexushub-engine --features test-vault) || exit 1
fi
```
and change the docs-only regex from `'^docs/|\.md$'` to `'^docs/|\.md$|^rust/'` (rust-only pushes skip the TypeScript checks; a `tests/helpers.ts` change still runs them).

- [ ] **Step 5: TS checks still green** — `bash scripts/check.sh` (helpers.ts changed). Expected: all pass.
- [ ] **Step 6: Commit** `git add tests/helpers.ts rust/scripts/parity.sh .githooks/pre-push && git commit -m "parity: NEXUSHUB_ENGINE=rust switch in test helper; Part 0 parity script; pre-push cargo test"`

**Checkpoint A (owner):** show in plain words: the 4 parity tests pass on both engines, the Rust unit tests list (what each protects), and one real refusal (e.g. engine refusing port 3200). Ask if anything should be checked differently before screens.

---

### Task 10: Leptos screens (Status + Security)

**Files:** Create `rust/ui/Cargo.toml`, `rust/ui/index.html`, `rust/ui/src/main.rs`.

- [ ] **Step 1: Crate**

```bash
cd rust && cargo new --bin ui --name nexushub-ui --vcs none && cd ui
cargo add leptos --features csr && cargo add gloo-net --features http && cargo add serde_json console_error_panic_hook
```

- [ ] **Step 2: index.html**

```html
<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>NexusHub — Rust</title>
  <link data-trunk rel="rust" data-wasm-opt="z" />
  <style>
    :root { color-scheme: dark; }
    body { font-family: -apple-system, system-ui, sans-serif; margin: 24px; background: #0b1020; color: #e6ecff; }
    header { display: flex; gap: 24px; align-items: baseline; }
    nav button, button { background: #16204a; color: #e6ecff; border: 1px solid #00fff0; padding: 6px 12px; cursor: pointer; }
    a { color: #00fff0; }
    section { margin: 24px 0; }
    dl { display: grid; grid-template-columns: 220px 1fr; gap: 6px; }
    input { background: #0f1736; color: #e6ecff; border: 1px solid #3b4a8a; padding: 6px; margin-right: 8px; }
    table { border-collapse: collapse; } td, th { border-bottom: 1px solid #26305e; padding: 4px 10px; text-align: left; }
  </style>
</head>
<body></body>
</html>
```

- [ ] **Step 3: src/main.rs**

```rust
use leptos::prelude::*;
use leptos::task::spawn_local;
use serde_json::{json, Value};

async fn get(path: &'static str) -> Value {
    match gloo_net::http::Request::get(path).send().await {
        Ok(r) => r.json().await.unwrap_or(Value::Null),
        Err(_) => Value::Null,
    }
}

async fn post(path: &str, body: Value) -> (u16, Value) {
    let Ok(req) = gloo_net::http::Request::post(path).json(&body) else { return (0, Value::Null) };
    match req.send().await {
        Ok(r) => (r.status(), r.json().await.unwrap_or(Value::Null)),
        Err(_) => (0, Value::Null),
    }
}

/// Unmeasured or missing shows as "—" (owner rule).
fn text(v: &Value) -> String {
    match v {
        Value::Null => "—".into(),
        Value::String(s) => s.clone(),
        other => other.to_string(),
    }
}

fn main() {
    console_error_panic_hook::set_once();
    mount_to_body(App);
}

#[component]
fn App() -> impl IntoView {
    let (tab, set_tab) = signal("status");
    view! {
        <header>
            <h1>"NexusHub — Rust screens"</h1>
            <nav>
                <button on:click=move |_| set_tab.set("status")>"Status"</button>
                " "
                <button on:click=move |_| set_tab.set("security")>"Security"</button>
                " "
                <a href="/">"Switch to React screens"</a>
            </nav>
        </header>
        <main>
            {move || if tab.get() == "security" { view! { <Security/> }.into_any() } else { view! { <Status/> }.into_any() }}
        </main>
    }
}

#[component]
fn Status() -> impl IntoView {
    let health = LocalResource::new(|| get("/api/v1/system/health"));
    view! {
        <Suspense fallback=|| view! { <p>"Loading…"</p> }>
            {move || health.get().map(|h| view! {
                <dl>
                    <dt>"Engine"</dt><dd>{text(&h["engine"])}</dd>
                    <dt>"Status"</dt><dd>{text(&h["status"])}</dd>
                    <dt>"Version"</dt><dd>{text(&h["version"])}</dd>
                    <dt>"Last saved to disk"</dt><dd>{text(&h["persistence"]["lastPersistAt"])}</dd>
                    <dt>"Audit log"</dt>
                    <dd>{if h["audit"]["ok"] == json!(true) { "intact".to_string() } else { format!("CHANGED — {}", text(&h["audit"]["problem"])) }}</dd>
                    <dt>"Cloud models"</dt><dd>{if h["localOnly"] == json!(true) { "off (local only)" } else { "on" }}</dd>
                </dl>
            })}
        </Suspense>
    }
}

#[component]
fn Security() -> impl IntoView {
    let (tick, set_tick) = signal(0u32);
    let audit = LocalResource::new(move || { tick.get(); get("/api/v1/rust/audit") });
    let secrets = LocalResource::new(move || { tick.get(); get("/api/v1/rust/secrets") });
    let (verify, set_verify) = signal(String::new());
    let (msg, set_msg) = signal(String::new());
    let (name, set_name) = signal(String::new());
    let (value, set_value) = signal(String::new());
    let (url, set_url) = signal(String::new());
    let (fence, set_fence) = signal(String::new());

    let check_log = move |_| spawn_local(async move {
        let v = get("/api/v1/rust/audit/verify").await;
        set_verify.set(if v["ok"] == json!(true) {
            format!("Intact: {} entries, none changed or removed.", text(&v["entries"]))
        } else {
            format!("CHANGED: {}", text(&v["problem"]))
        });
    });
    let save = move |_| spawn_local(async move {
        set_msg.set("Waiting for Touch ID on the Mac…".into());
        let (code, v) = post("/api/v1/rust/secrets", json!({"name": name.get_untracked(), "value": value.get_untracked()})).await;
        set_value.set(String::new());
        set_msg.set(match code {
            201 => "Saved in the Keychain.".into(),
            403 => "Not saved: Touch ID was not given.".into(),
            _ => format!("Not saved: {}", text(&v["error"])),
        });
        set_tick.update(|t| *t += 1);
    });
    let check_url = move |_| spawn_local(async move {
        let (_, v) = post("/api/v1/rust/fence/check", json!({"url": url.get_untracked()})).await;
        set_fence.set(if v["allowed"] == json!(true) { "Allowed.".into() } else { format!("Blocked: {}", text(&v["reason"])) });
    });

    view! {
        <section>
            <h2>"Keys (kept in the Mac's Keychain, never shown again)"</h2>
            <Suspense fallback=|| "…">
                {move || secrets.get().map(|s| view! {
                    <ul>{s["names"].as_array().cloned().unwrap_or_default().into_iter().map(|n| view! { <li>{text(&n)}</li> }).collect_view()}</ul>
                })}
            </Suspense>
            <input placeholder="name, e.g. kimi" prop:value=name on:input=move |ev| set_name.set(event_target_value(&ev)) />
            <input type="password" placeholder="key" prop:value=value on:input=move |ev| set_value.set(event_target_value(&ev)) />
            <button on:click=save>"Save key (Touch ID)"</button>
            <p>{msg}</p>
        </section>
        <section>
            <h2>"Can the app reach this address?"</h2>
            <input placeholder="http://…" prop:value=url on:input=move |ev| set_url.set(event_target_value(&ev)) />
            <button on:click=check_url>"Check"</button>
            <p>{fence}</p>
        </section>
        <section>
            <h2>"Audit log (newest first)"</h2>
            <button on:click=check_log>"Check nobody changed it"</button>
            <p>{verify}</p>
            <Suspense fallback=|| "…">
                {move || audit.get().map(|a| view! {
                    <table>
                        <tr><th>"When"</th><th>"Who"</th><th>"What"</th><th>"On"</th><th>"Result"</th></tr>
                        {a["entries"].as_array().cloned().unwrap_or_default().into_iter().map(|e| view! {
                            <tr><td>{text(&e["ts"])}</td><td>{text(&e["actor"])}</td><td>{text(&e["act"])}</td><td>{text(&e["target"])}</td><td>{text(&e["outcome"])}</td></tr>
                        }).collect_view()}
                    </table>
                })}
            </Suspense>
        </section>
    }
}
```

- [ ] **Step 4: Build** `cd rust/ui && trunk build --release --public-url /r/` — Expected: `rust/ui/dist/index.html` + wasm.
- [ ] **Step 5: Smoke in the headless engine** (test build, temp data):

```bash
D=$(mktemp -d); NEXUSHUB_DB=$D/t.db NEXUSHUB_ADMIN_TOKEN=dev PORT=4291 rust/target/debug/nexushub-engine &
```
Open `http://127.0.0.1:4291/r/` in the built-in browser pane, sign in via `POST /api/v1/auth/login {"token":"dev"}` from the page console, check Status shows "rust / ok / intact", Security page lists audit rows; no CSP errors in console. Stop the engine.

- [ ] **Step 6: Commit** `git add rust/ui/Cargo.toml rust/ui/Cargo.lock rust/ui/index.html rust/ui/src/main.rs && git commit -m "rust: Leptos screens (status, security)"`

---

### Task 11: Tauri app (window, switch, Touch ID, signing)

**Files:** Create `rust/app/Cargo.toml`, `rust/app/build.rs`, `rust/app/tauri.conf.json`, `rust/app/icons/*`, `rust/app/src/main.rs`, `rust/app/src/touchid.rs`, `rust/scripts/build-app.sh`; modify `rust/Cargo.toml` members.

- [ ] **Step 1: Crate + icons**

```bash
cd rust && cargo new --bin app --name nexushub-app --vcs none && cd app
cargo add tauri && cargo add --build tauri-build
cargo add nexushub-engine --path ../engine
cargo add tokio --features net
cargo add objc2 block2 && cargo add objc2-foundation --features NSString,NSError
cargo add objc2-local-authentication --features LAContext,block2
# default icons: scaffold once in a temp folder and copy
T=$(mktemp -d) && (cd "$T" && cargo tauri init --ci -A x -W x -D ../dist -P http://localhost:1) && cp -R "$T/src-tauri/icons" ./icons
```
`rust/Cargo.toml`: `members = ["engine", "app"]`.

- [ ] **Step 2: build.rs** — `fn main() { tauri_build::build() }`

- [ ] **Step 3: tauri.conf.json**

```json
{
  "$schema": "https://schema.tauri.app/config/2",
  "productName": "NexusHub-Rust",
  "version": "0.1.0",
  "identifier": "com.nexushub.rust",
  "build": { "frontendDist": "../ui/dist" },
  "app": { "windows": [], "security": { "csp": null } },
  "bundle": {
    "active": true,
    "targets": ["app"],
    "icon": ["icons/32x32.png", "icons/128x128.png", "icons/128x128@2x.png", "icons/icon.icns", "icons/icon.png"],
    "resources": { "../target/react-dist/": "react-dist/", "../ui/dist/": "ui-dist/" },
    "macOS": { "signingIdentity": "-", "hardenedRuntime": true, "minimumSystemVersion": "13.0" }
  }
}
```
No capabilities file: the window loads http://127.0.0.1:4200 and gets no Tauri IPC (smaller attack surface). CSP is sent by the engine.

- [ ] **Step 4: touchid.rs**

```rust
use std::sync::mpsc;
use std::time::Duration;

use block2::RcBlock;
use objc2::runtime::Bool;
use objc2_foundation::{NSError, NSString};
use objc2_local_authentication::{LAContext, LAPolicy};

/// macOS's own Touch ID sheet (falls back to the Mac password). `reason` is shown to the owner.
pub fn ask(reason: &str) -> bool {
    let (tx, rx) = mpsc::channel();
    let block = RcBlock::new(move |ok: Bool, _err: *mut NSError| { let _ = tx.send(ok.as_bool()); });
    unsafe {
        let ctx = LAContext::new();
        ctx.evaluatePolicy_localizedReason_reply(LAPolicy::DeviceOwnerAuthentication, &NSString::from_str(reason), &block);
    }
    rx.recv_timeout(Duration::from_secs(120)).unwrap_or(false)
}
```

- [ ] **Step 5: main.rs**

```rust
mod touchid;

use nexushub_engine::config::{default_dir, Config};
use nexushub_engine::{presence, serve, Engine};
use tauri::menu::{Menu, MenuItemBuilder, SubmenuBuilder};
use tauri::{Manager, WebviewUrl, WebviewWindowBuilder};

// The app can never be built with test keys or auto-approved Touch ID.
const _: () = assert!(!nexushub_engine::TEST_VAULT, "the app must never be built with the test-vault feature");
const BASE: &str = "http://127.0.0.1:4200";

fn choice_file() -> std::path::PathBuf { default_dir().join("screens.txt") }
fn screens_path() -> &'static str {
    if std::fs::read_to_string(choice_file()).unwrap_or_default().trim() == "rust" { "/r/" } else { "/" }
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let res = app.path().resource_dir()?;
            let mut cfg = Config::from_env();
            cfg.react_dist = res.join("react-dist");
            cfg.ui_dist = res.join("ui-dist");
            presence::set_asker(Box::new(touchid::ask));
            let engine = Engine::open(cfg)?;
            let listener = std::net::TcpListener::bind(("127.0.0.1", 4200))?;
            listener.set_nonblocking(true)?;
            let code = engine.mint_once();
            tauri::async_runtime::spawn(async move {
                let l = tokio::net::TcpListener::from_std(listener).expect("listener");
                if let Err(e) = serve(engine, l).await { eprintln!("engine stopped: {e}"); }
            });
            let screens = SubmenuBuilder::new(app, "Screens")
                .item(&MenuItemBuilder::with_id("react", "React screens").build(app)?)
                .item(&MenuItemBuilder::with_id("rust", "Rust screens").build(app)?)
                .build()?;
            let menu = Menu::default(app.handle())?;
            menu.append(&screens)?;
            app.set_menu(menu)?;
            let url = format!("{BASE}/api/v1/auth/once?code={code}&next={}", screens_path());
            WebviewWindowBuilder::new(app, "main", WebviewUrl::External(url.parse()?))
                .title("NexusHub (Rust)")
                .inner_size(1400.0, 900.0)
                .build()?;
            Ok(())
        })
        .on_menu_event(|app, ev| {
            let id = ev.id().as_ref();
            if id != "react" && id != "rust" { return; }
            let _ = std::fs::write(choice_file(), id);
            if let Some(w) = app.get_webview_window("main") {
                let path = if id == "rust" { "/r/" } else { "/" };
                if let Ok(u) = format!("{BASE}{path}").parse() { let _ = w.navigate(u); }
            }
        })
        .run(tauri::generate_context!())
        .expect("NexusHub-Rust failed to start");
}
```

- [ ] **Step 6: build-app.sh**

```bash
#!/bin/bash
# Builds NexusHub-Rust.app: React screens (from this checkout's web/), Leptos screens, signed (ad-hoc) bundle.
# Never builds into web/dist (the live app serves that on main).
set -euo pipefail
cd "$(dirname "$0")/../.."
source ~/.cargo/env
(cd web && npx tsc -b && npx vite build --outDir "$PWD/../rust/target/react-dist" --emptyOutDir)
(cd rust/ui && trunk build --release --public-url /r/)
(cd rust/app && cargo tauri build --bundles app)
APP=rust/target/release/bundle/macos/NexusHub-Rust.app
codesign --verify --deep --strict "$APP" && codesign -dv "$APP" 2>&1 | grep -E 'Signature|flags'
echo "Built $APP"
```
`chmod +x rust/scripts/build-app.sh`.

- [ ] **Step 7: Build and check** `rust/scripts/build-app.sh` — Expected: `Signature=adhoc`, `flags=0x10002(adhoc,runtime)`.

- [ ] **Step 8: Commit**

```bash
git add rust/Cargo.toml rust/Cargo.lock rust/app/Cargo.toml rust/app/build.rs rust/app/tauri.conf.json rust/app/icons rust/app/src/main.rs rust/app/src/touchid.rs rust/scripts/build-app.sh
git commit -m "rust: Tauri app shell (screen switch, Touch ID, one-time sign-in, ad-hoc signed)"
```

---

### Task 12: Owner try-out, parity table, PR

- [ ] **Step 1: Run the app** — `open rust/target/release/bundle/macos/NexusHub-Rust.app` (outside quiet-hours limits: nothing loads models). Check, with the owner watching:
  1. Window opens signed in; Screens menu flips React ↔ Rust and remembers it after reopening.
  2. Rust Status page: engine rust, status ok, audit intact.
  3. Security page: save a test key → macOS Touch ID sheet appears; cancel → "Not saved"; approve → name listed, value never shown; audit shows both rows.
  4. Fence check: `http://127.0.0.1:3200/` blocked, `http://127.0.0.1:11434/` allowed, `https://example.com/` blocked.
  5. "Check nobody changed it" → intact.
  6. React screens load (most pages show errors/empty: their endpoints arrive in Parts 1–4 — expected, say so).
  7. Keychain Access shows items under service `NexusHub-Rust`; the data folder holds no readable key or text.
- [ ] **Step 2: PARITY.md** — Part 0 row: the 4 tests by name, pass on Rust; Rust unit tests count; known gaps:
  health lacks `brain`, `referee`, `phoneAlert` (Part 1/4); cookie-login and Bearer-accept tests need `/api/v1/providers` (Part 1); `sit` tests need providers (Part 1); `static.test.ts` checks TypeScript source (TS-only); React screens mostly empty until their parts land; external fonts blocked by CSP by design.
- [ ] **Step 3: Commit, push, PR** `git add rust/PARITY.md && git commit -m "rust: Part 0 parity table"`; push `rust-part0` to `claude`; PR body with summary, test evidence, "API change: none (Rust-only /api/v1/rust/* and /api/v1/auth/once)". Merge only on the owner's word.
