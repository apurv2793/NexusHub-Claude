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
