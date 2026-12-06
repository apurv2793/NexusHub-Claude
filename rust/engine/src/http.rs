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
