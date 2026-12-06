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
