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
