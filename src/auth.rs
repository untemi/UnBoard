use std::collections::HashSet;
use std::path::{Path, PathBuf};

use argon2::password_hash::{PasswordHash, PasswordHasher, PasswordVerifier, SaltString};
use argon2::Argon2;
use rand_core::{OsRng, RngCore};
use tokio::sync::RwLock;

pub struct SettingsLock {
    lock_file: PathBuf,
    sessions: RwLock<HashSet<String>>,
}

impl SettingsLock {
    pub fn new(config_base_path: &Path) -> Self {
        let dir = config_base_path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or_else(|| Path::new("."));
        Self {
            lock_file: dir.join("settings.lock"),
            sessions: RwLock::new(HashSet::new()),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.read_hash().is_some()
    }

    fn read_hash(&self) -> Option<String> {
        let raw = std::fs::read_to_string(&self.lock_file).ok()?;
        let trimmed = raw.trim().to_string();
        if trimmed.is_empty() {
            None
        } else {
            Some(trimmed)
        }
    }

    fn write_hash(&self, phc: &str) -> Result<(), String> {
        if let Some(parent) = self.lock_file.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create lock directory: {e}"))?;
            }
        }
        std::fs::write(&self.lock_file, format!("{phc}\n"))
            .map_err(|e| format!("Failed to write lock file: {e}"))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&self.lock_file, std::fs::Permissions::from_mode(0o600));
        }

        Ok(())
    }

    pub async fn is_authorized(&self, token: Option<&str>) -> bool {
        if !self.is_enabled() {
            return true;
        }
        let Some(tok) = token else {
            return false;
        };
        let guard = self.sessions.read().await;
        guard.contains(tok)
    }

    pub fn verify_password(&self, password: &str) -> bool {
        let Some(stored) = self.read_hash() else {
            return true;
        };
        let Ok(parsed) = PasswordHash::new(&stored) else {
            return false;
        };
        Argon2::default()
            .verify_password(password.as_bytes(), &parsed)
            .is_ok()
    }

    pub async fn unlock(&self, password: &str) -> Result<String, &'static str> {
        if !self.verify_password(password) {
            return Err("Invalid password");
        }
        Ok(self.issue_session().await)
    }

    pub async fn set_password(&self, new_password: &str) -> Result<String, String> {
        if new_password.len() < 4 {
            return Err("Password must be at least 4 characters".to_string());
        }
        let salt = SaltString::generate(&mut OsRng);
        let hash = Argon2::default()
            .hash_password(new_password.as_bytes(), &salt)
            .map_err(|e| format!("Failed to hash password: {e}"))?
            .to_string();

        self.write_hash(&hash)?;

        // Invalidate previous sessions and issue a fresh token for this caller
        let token = generate_token();
        let mut guard = self.sessions.write().await;
        guard.clear();
        guard.insert(token.clone());
        Ok(token)
    }

    pub async fn remove_password(&self) -> Result<(), String> {
        if self.lock_file.exists() {
            std::fs::remove_file(&self.lock_file)
                .map_err(|e| format!("Failed to remove lock file: {e}"))?;
        }
        let mut guard = self.sessions.write().await;
        guard.clear();
        Ok(())
    }

    pub async fn revoke_session(&self, token: Option<&str>) {
        if let Some(tok) = token {
            let mut guard = self.sessions.write().await;
            guard.remove(tok);
        }
    }

    async fn issue_session(&self) -> String {
        let token = generate_token();
        let mut guard = self.sessions.write().await;
        if guard.len() >= 64 {
            guard.clear();
        }
        guard.insert(token.clone());
        token
    }
}

fn generate_token() -> String {
    let mut bytes = [0u8; 32];
    OsRng.fill_bytes(&mut bytes);
    let mut out = String::with_capacity(64);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn argon2_lock_roundtrip() {
        let dir = std::env::temp_dir().join(format!("unboard-lock-test-{}", generate_token()));
        std::fs::create_dir_all(&dir).unwrap();
        let lock = SettingsLock::new(&dir.join("config.toml"));

        assert!(!lock.is_enabled());
        assert!(lock.is_authorized(None).await);

        let token = lock.set_password("hunter2").await.unwrap();
        assert!(lock.is_enabled());
        assert!(!lock.is_authorized(None).await);
        assert!(lock.is_authorized(Some(&token)).await);
        assert!(lock.verify_password("hunter2"));
        assert!(!lock.verify_password("wrong"));

        // Verify stored hash is Argon2id PHC, never plaintext
        let disk = std::fs::read_to_string(dir.join("settings.lock")).unwrap();
        assert!(disk.starts_with("$argon2id$"));
        assert!(!disk.contains("hunter2"));

        lock.revoke_session(Some(&token)).await;
        assert!(!lock.is_authorized(Some(&token)).await);

        let token2 = lock.unlock("hunter2").await.unwrap();
        assert!(lock.is_authorized(Some(&token2)).await);

        lock.remove_password().await.unwrap();
        assert!(!lock.is_enabled());
        assert!(lock.is_authorized(None).await);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
