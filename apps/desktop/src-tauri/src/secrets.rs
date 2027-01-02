//! OS の資格情報ストア（Windows の資格情報マネージャー）への読み書き。

const SERVICE: &str = "com.oiko.app";
/// 読み書きを許す名前（任意の資格情報には触れない）
const KEYS: &[&str] = &["claude", "rakuten-bank", "rakuten-bank-passphrase", "rakuten-card", "slack"];

fn entry(key: &str) -> Result<keyring::Entry, String> {
    if !KEYS.contains(&key) {
        return Err(format!("許可されていない名前です: {key}"));
    }
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

pub fn read(key: &str) -> Result<Option<String>, String> {
    match entry(key)?.get_password() {
        Ok(v) => Ok(Some(v)),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(e) => Err(e.to_string()),
    }
}

#[tauri::command]
pub fn secret_exists(key: String) -> Result<bool, String> {
    Ok(read(&key)?.is_some())
}

#[tauri::command]
pub fn secret_set(key: String, value: String) -> Result<(), String> {
    entry(&key)?.set_password(&value).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn secret_delete(key: String) -> Result<(), String> {
    match entry(&key)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(e.to_string()),
    }
}

/// 画面に値を返すのは Claude の API キーだけ（API の呼び出しに必要なため）
#[tauri::command]
pub fn claude_api_key() -> Result<Option<String>, String> {
    read("claude")
}
