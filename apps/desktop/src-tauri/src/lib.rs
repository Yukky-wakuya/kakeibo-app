// Rust 側はプラグインの登録と、OS の資格情報ストアへの読み書きだけを行う。
// ロジックはすべて TypeScript（packages/*）にある。

mod secrets;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_exists,
            secrets::secret_set,
            secrets::secret_delete,
            secrets::claude_api_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
