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
    let ct = XChaCha20Poly1305::new(&chacha20poly1305::Key::from(*key))
        .encrypt(&XNonce::from(nonce), Payload { msg: plain, aad })
        .expect("encrypt");
    [nonce.as_slice(), &ct].concat()
}

pub fn open(key: &Key, sealed: &[u8], aad: &[u8]) -> Result<Vec<u8>, String> {
    if sealed.len() < 24 {
        return Err("sealed data too short".into());
    }
    let (nonce, ct) = sealed.split_at(24);
    XChaCha20Poly1305::new(&chacha20poly1305::Key::from(*key))
        .decrypt(&XNonce::try_from(nonce).map_err(|_| "bad nonce".to_string())?, Payload { msg: ct, aad })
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
