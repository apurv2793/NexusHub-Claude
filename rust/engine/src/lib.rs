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
