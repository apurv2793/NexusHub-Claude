use std::path::Path;
use std::sync::Mutex;

use rusqlite::{params, Connection, OptionalExtension};
use serde_json::Value;

use crate::crypto::{open, seal, Key};

/// Part 0 tables. Same layout as server/db.ts (id, data, updated_at) but `data` is sealed.
pub const TABLES: &[&str] = &["settings", "chat_keys", "allowed_hosts", "secrets"];

pub struct Store {
    conn: Mutex<Connection>,
    key: Key,
    pub last_write: Mutex<Option<String>>,
    pub last_error: Mutex<Option<String>>,
}

fn table(t: &str) -> Result<&'static str, String> {
    TABLES.iter().find(|x| **x == t).copied().ok_or_else(|| format!("unknown table {t}"))
}

fn aad(t: &str, id: &str) -> Vec<u8> { format!("{t}/{id}").into_bytes() }

pub fn now() -> String { chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true) }

impl Store {
    pub fn open(path: &Path, key: Key) -> Result<Self, String> {
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        conn.execute_batch("PRAGMA journal_mode=WAL; PRAGMA busy_timeout=15000;").map_err(|e| e.to_string())?;
        for t in TABLES {
            conn.execute_batch(&format!(
                "CREATE TABLE IF NOT EXISTS {t} (id TEXT PRIMARY KEY, data BLOB NOT NULL, updated_at TEXT NOT NULL)"
            ))
            .map_err(|e| e.to_string())?;
        }
        Ok(Store { conn: Mutex::new(conn), key, last_write: Mutex::new(None), last_error: Mutex::new(None) })
    }

    fn noted<T>(&self, r: Result<T, String>) -> Result<T, String> {
        match &r {
            Ok(_) => { *self.last_write.lock().unwrap() = Some(now()); *self.last_error.lock().unwrap() = None; }
            Err(e) => *self.last_error.lock().unwrap() = Some(e.clone()),
        }
        r
    }

    pub fn put(&self, t: &str, id: &str, v: &Value) -> Result<(), String> {
        let t = table(t)?;
        let sealed = seal(&self.key, v.to_string().as_bytes(), &aad(t, id));
        let r = self.conn.lock().unwrap()
            .execute(&format!("INSERT OR REPLACE INTO {t} (id, data, updated_at) VALUES (?1, ?2, ?3)"), params![id, sealed, now()])
            .map(|_| ()).map_err(|e| e.to_string());
        self.noted(r)
    }

    pub fn get(&self, t: &str, id: &str) -> Result<Option<Value>, String> {
        let t = table(t)?;
        let row: Option<Vec<u8>> = self.conn.lock().unwrap()
            .query_row(&format!("SELECT data FROM {t} WHERE id = ?1"), params![id], |r| r.get(0))
            .optional().map_err(|e| e.to_string())?;
        row.map(|b| self.decode(t, id, &b)).transpose()
    }

    pub fn list(&self, t: &str) -> Result<Vec<Value>, String> {
        let t = table(t)?;
        let conn = self.conn.lock().unwrap();
        let mut st = conn.prepare(&format!("SELECT id, data FROM {t} ORDER BY id")).map_err(|e| e.to_string())?;
        let rows = st.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, Vec<u8>>(1)?))).map_err(|e| e.to_string())?;
        let mut out = vec![];
        for row in rows {
            let (id, b) = row.map_err(|e| e.to_string())?;
            match self.decode(t, &id, &b) {
                Ok(v) => out.push(v),
                Err(e) => eprintln!("[store] skipping row {t}/{id}: {e}"), // one bad row must not hide the rest
            }
        }
        Ok(out)
    }

    pub fn delete(&self, t: &str, id: &str) -> Result<bool, String> {
        let t = table(t)?;
        let r = self.conn.lock().unwrap()
            .execute(&format!("DELETE FROM {t} WHERE id = ?1"), params![id])
            .map(|n| n > 0).map_err(|e| e.to_string());
        self.noted(r)
    }

    fn decode(&self, t: &str, id: &str, b: &[u8]) -> Result<Value, String> {
        let plain = open(&self.key, b, &aad(t, id))?;
        serde_json::from_slice(&plain).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::random;
    use serde_json::json;

    #[test]
    fn roundtrip_list_delete() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(&d.path().join("t.db"), random()).unwrap();
        s.put("settings", "a", &json!({"x": 1})).unwrap();
        assert_eq!(s.get("settings", "a").unwrap(), Some(json!({"x": 1})));
        assert_eq!(s.list("settings").unwrap().len(), 1);
        assert!(s.delete("settings", "a").unwrap());
        assert_eq!(s.get("settings", "a").unwrap(), None);
        assert!(s.last_write.lock().unwrap().is_some());
    }

    #[test]
    fn no_plaintext_on_disk() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("t.db");
        let s = Store::open(&p, random()).unwrap();
        s.put("settings", "a", &json!({"note": "secret-marker-123"})).unwrap();
        for f in [p.clone(), d.path().join("t.db-wal")] {
            if let Ok(bytes) = std::fs::read(&f) {
                assert!(!bytes.windows(17).any(|w| w == b"secret-marker-123"), "{}", f.display());
            }
        }
    }

    #[test]
    fn row_moved_to_other_id_fails() {
        let d = tempfile::tempdir().unwrap();
        let s = Store::open(&d.path().join("t.db"), random()).unwrap();
        s.put("settings", "a", &json!(1)).unwrap();
        s.conn.lock().unwrap().execute("UPDATE settings SET id = 'b' WHERE id = 'a'", []).unwrap();
        assert!(s.get("settings", "b").is_err());
    }

    #[test]
    fn wrong_key_and_unknown_table() {
        let d = tempfile::tempdir().unwrap();
        let p = d.path().join("t.db");
        Store::open(&p, random()).unwrap().put("settings", "a", &json!(1)).unwrap();
        assert!(Store::open(&p, random()).unwrap().get("settings", "a").is_err());
        assert!(Store::open(&p, random()).unwrap().put("nope; DROP", "a", &json!(1)).is_err());
    }
}
