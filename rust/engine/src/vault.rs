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
