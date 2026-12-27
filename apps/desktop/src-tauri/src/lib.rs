// Rust 側は、プラグインの登録・OS の資格情報ストア・Slack への送信・楽天のサイトを開く専用の窓だけを受け持つ。
// ロジックはすべて TypeScript（packages/*）にある。

mod secrets;
mod slack;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_exists,
            secrets::secret_set,
            secrets::secret_delete,
            secrets::claude_api_key,
            slack::slack_post,
            sync::sync_open,
            sync::sync_snapshot,
            sync::sync_click,
            sync::sync_goto,
            sync::sync_login,
            sync::sync_show,
            sync::sync_close,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
