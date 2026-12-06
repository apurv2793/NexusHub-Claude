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
