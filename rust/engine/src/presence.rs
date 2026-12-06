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
