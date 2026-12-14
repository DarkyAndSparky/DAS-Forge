// The system store for the device token. Only one fixed name may be read or written, so a script that got into the window
// (it cannot, the page has a strict CSP, but defence in depth) could not use these commands as a general key store.
const SERVICE: &str = "das-client";
const ALLOWED: &str = "session";

#[cfg(any(windows, target_os = "macos", target_os = "linux"))]
fn entry(key: &str) -> Result<keyring::Entry, String> {
    if key != ALLOWED {
        return Err("unknown key".into());
    }
    keyring::Entry::new(SERVICE, key).map_err(|e| e.to_string())
}

#[tauri::command]
fn secret_get(key: String) -> Result<Option<String>, String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        match entry(&key)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (key, SERVICE, ALLOWED);
        Err("unsupported".into())
    }
}

#[tauri::command]
fn secret_set(key: String, value: String) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        entry(&key)?.set_password(&value).map_err(|e| e.to_string())
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = (key, value);
        Err("unsupported".into())
    }
}

#[tauri::command]
fn secret_delete(key: String) -> Result<(), String> {
    #[cfg(any(windows, target_os = "macos", target_os = "linux"))]
    {
        match entry(&key)?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(e.to_string()),
        }
    }
    #[cfg(not(any(windows, target_os = "macos", target_os = "linux")))]
    {
        let _ = key;
        Err("unsupported".into())
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .invoke_handler(tauri::generate_handler![
            secret_get,
            secret_set,
            secret_delete
        ])
        .run(tauri::generate_context!())
        .expect("error while running the application");
}

#[cfg(all(test, any(windows, target_os = "macos", target_os = "linux")))]
mod tests {
    use super::*;

    // Only the one fixed name may reach the system store; anything else is refused before the store is touched.
    #[test]
    fn refuses_any_key_but_the_session() {
        for key in ["", "other", "Session", "session ", "../session"] {
            assert_eq!(
                entry(key).err().as_deref(),
                Some("unknown key"),
                "key {key:?}"
            );
        }
    }

    #[test]
    fn the_commands_refuse_a_foreign_key_too() {
        assert_eq!(secret_get("x".into()), Err("unknown key".to_string()));
        assert_eq!(
            secret_set("x".into(), "v".into()),
            Err("unknown key".to_string())
        );
        assert_eq!(secret_delete("x".into()), Err("unknown key".to_string()));
    }
}
