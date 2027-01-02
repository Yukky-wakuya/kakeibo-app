// Rust 側は、プラグインの登録・OS の資格情報ストア・Slack への送信・Claude Code の呼び出し・楽天・Amazon のサイトを開く専用の窓だけを受け持つ。
// ロジックはすべて TypeScript（packages/*）にある。

mod claude_code;
mod secrets;
mod slack;
mod sync;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // 二重に起動すると自動取得と週間レポートも二重に動くため、2 つ目は今の窓を前に出して終わる。
    // 開発版はインストール版と並べて使えるよう対象外にする。最初に登録する必要がある。
    #[cfg(not(debug_assertions))]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
        use tauri::Manager;
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
    }));
    builder
        .plugin(tauri_plugin_sql::Builder::new().build())
        .plugin(tauri_plugin_autostart::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            secrets::secret_exists,
            secrets::secret_set,
            secrets::secret_delete,
            secrets::claude_api_key,
            claude_code::claude_plan_status,
            claude_code::claude_plan_ask,
            slack::slack_post,
            sync::sync_open,
            sync::sync_snapshot,
            sync::sync_click,
            sync::sync_goto,
            sync::sync_login,
            sync::sync_period,
            sync::sync_orders,
            sync::sync_outline,
            sync::passphrase::sync_passphrase,
            sync::passphrase::passphrase_save,
            sync::passphrase::passphrase_questions,
            sync::sync_show,
            sync::sync_close,
        ])
        // 専用の窓だけが残ると、本体のないまま動き続け、次の起動でも本体が開かない
        .on_window_event(|window, event| {
            use tauri::Manager;
            if window.label() == "main" && matches!(event, tauri::WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
