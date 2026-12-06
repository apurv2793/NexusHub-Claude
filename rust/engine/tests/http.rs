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
