//! 楽天のサイトを専用の窓で開き、CSV を受け取る。
//! 「次に何をするか」は TypeScript（packages/adapter-rakuten-web）が決める。ここでは、
//! 開けるサイト・押せるもの・ログイン情報を入れる相手を固定し、パスワードを画面側へ渡さない。

pub mod passphrase;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::sync::{Mutex, mpsc};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::webview::{DownloadEvent, NewWindowResponse, PageLoadEvent};
use tauri::{AppHandle, Emitter, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

const MAX_BYTES: u64 = 10 * 1024 * 1024;

struct Site {
    id: &'static str,
    title: &'static str,
    start: &'static str,
    /// ログイン情報を入れてよいホスト（完全一致）
    login_hosts: &'static [&'static str],
}

const SITES: &[Site] = &[
    Site {
        id: "rakuten-bank",
        title: "楽天銀行 - Oiko",
        start: "https://fes.rakuten-bank.co.jp/MS/main/RbS?CurrentPageID=START&&COMMAND=LOGIN",
        login_hosts: &["fes.rakuten-bank.co.jp"],
    },
    Site {
        id: "rakuten-card",
        title: "楽天カード - Oiko",
        start: "https://www.rakuten-card.co.jp/e-navi/",
        login_hosts: &["login.account.rakuten.com"],
    },
];

/// 専用の窓で開いてよいサイト
const DOMAINS: &[&str] = &["rakuten-bank.co.jp", "rakuten-card.co.jp", "rakuten.co.jp", "rakuten.com"];

fn site(id: &str) -> Result<&'static Site, String> {
    SITES.iter().find(|s| s.id == id).ok_or_else(|| format!("対応していないサイトです: {id}"))
}

fn allowed(url: &Url) -> bool {
    if url.as_str() == "about:blank" {
        return true;
    }
    let host = url.host_str().unwrap_or("");
    url.scheme() == "https"
        && DOMAINS.iter().any(|d| host == *d || host.strip_suffix(d).is_some_and(|h| h.ends_with('.')))
}

fn window(app: &AppHandle, id: &str) -> Result<WebviewWindow, String> {
    app.get_webview_window(&format!("sync-{}", site(id)?.id)).ok_or_else(|| "closed".into())
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Downloaded {
    site: &'static str,
    file_name: String,
    bytes: Vec<u8>,
}

#[derive(Deserialize, Serialize)]
struct Credentials {
    user: String,
    password: String,
}

fn take_file(path: &PathBuf) -> Option<Vec<u8>> {
    let small = std::fs::metadata(path).is_ok_and(|m| m.len() <= MAX_BYTES);
    let bytes = if small { std::fs::read(path).ok() } else { None };
    let _ = std::fs::remove_file(path);
    bytes
}

#[tauri::command(async)]
pub fn sync_open(app: AppHandle, id: String, visible: bool) -> Result<(), String> {
    let site = site(&id)?;
    if let Ok(old) = window(&app, &id) {
        old.destroy().map_err(|e| e.to_string())?;
    }
    let dir = app.path().app_cache_dir().map_err(|e| e.to_string())?.join("sync");
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let profile = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("sync-profile");
    // 受け取り中のファイル（保存先と、元のファイル名）
    let pending: Mutex<Option<(PathBuf, String)>> = Mutex::new(None);
    let popup = app.clone();
    WebviewWindowBuilder::new(
        &app,
        format!("sync-{}", site.id),
        WebviewUrl::External(site.start.parse().map_err(|_| "URL が不正です")?),
    )
    .title(site.title)
    .inner_size(1100.0, 800.0)
    .visible(visible)
    .data_directory(profile)
    .on_navigation(allowed)
    // 別窓で開くリンクは同じ窓で開く
    .on_new_window(move |url, _| {
        if allowed(&url)
            && let Ok(w) = window(&popup, site.id)
        {
            let _ = w.navigate(url);
        }
        NewWindowResponse::Deny
    })
    // どのサイトを開いているかを窓の題名に出す
    .on_page_load(move |w, payload| {
        if payload.event() == PageLoadEvent::Finished {
            let _ = w.set_title(&format!("{} ({})", site.title, payload.url().host_str().unwrap_or("")));
        }
    })
    .on_download(move |webview, event| {
        match event {
            DownloadEvent::Requested { destination, .. } => {
                let name = destination.file_name().map(|n| n.to_string_lossy().into_owned());
                let stamp = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_nanos());
                let path = dir.join(format!("{}-{stamp}.tmp", site.id));
                *destination = path.clone();
                *pending.lock().unwrap() = Some((path, name.unwrap_or_else(|| "download.csv".into())));
            }
            DownloadEvent::Finished { success, .. } => {
                if let Some((path, file_name)) = pending.lock().unwrap().take()
                    && let Some(bytes) = take_file(&path)
                    && success
                {
                    let payload = Downloaded { site: site.id, file_name, bytes };
                    let _ = webview.app_handle().emit_to("main", "sync-download", payload);
                }
            }
            _ => {}
        }
        true
    })
    .build()
    .map_err(|e| e.to_string())?;
    Ok(())
}

fn eval(w: &WebviewWindow, js: String) -> Result<String, String> {
    let (tx, rx) = mpsc::channel();
    w.eval_with_callback(js, move |v| {
        let _ = tx.send(v);
    })
    .map_err(|e| e.to_string())?;
    // ページの切り替えと重なるなどしてスクリプトが失敗すると、空の文字列が届く
    match rx.recv_timeout(Duration::from_secs(10)) {
        Ok(v) if v.is_empty() => Err("画面を読み取れませんでした".into()),
        Ok(v) => Ok(v),
        Err(_) => Err("timeout".into()),
    }
}

fn snapshot_script() -> String {
    let passphrase = include_str!("passphrase.js").replace("__ARGS__", "null");
    let period = include_str!("period.js").replace("__ARGS__", "null");
    include_str!("snapshot.js").replace("__PASSPHRASE__", &passphrase).replace("__PERIOD__", &period)
}

/// ページの状態（JSON）。読み込み中などで読めなければ "null"
#[tauri::command(async)]
pub fn sync_snapshot(app: AppHandle, id: String) -> Result<String, String> {
    let w = window(&app, &id)?;
    Ok(eval(&w, snapshot_script()).unwrap_or_else(|_| "null".into()))
}

#[tauri::command(async)]
pub fn sync_click(app: AppHandle, id: String, index: u32) -> Result<(), String> {
    let js = include_str!("click.js").replace("__INDEX__", &index.to_string());
    window(&app, &id)?.eval(js).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn sync_goto(app: AppHandle, id: String, url: Url) -> Result<(), String> {
    if !allowed(&url) {
        return Err("開けないサイトです".into());
    }
    window(&app, &id)?.navigate(url).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn sync_login(app: AppHandle, id: String) -> Result<(), String> {
    let site = site(&id)?;
    let w = window(&app, &id)?;
    let url = w.url().map_err(|e| e.to_string())?;
    if url.scheme() != "https" || !site.login_hosts.contains(&url.host_str().unwrap_or("")) {
        return Err("ログイン画面ではないため、ログイン情報を入れませんでした".into());
    }
    let saved = crate::secrets::read(site.id)?.ok_or("ログイン情報が登録されていません")?;
    let c: Credentials = serde_json::from_str(&saved).map_err(|_| "ログイン情報を読めません")?;
    let json = serde_json::to_string(&c).map_err(|_| "ログイン情報を読めません")?;
    w.eval(include_str!("login.js").replace("__CREDENTIALS__", &json)).map_err(|e| e.to_string())
}

/// 明細の期間（YYYY-MM-DD）を、空の欄にだけ入れる
#[tauri::command(async)]
pub fn sync_period(app: AppHandle, id: String, from: String, to: String) -> Result<(), String> {
    let site = site(&id)?;
    let w = window(&app, &id)?;
    let url = w.url().map_err(|e| e.to_string())?;
    let host = url.host_str().unwrap_or("");
    if url.scheme() != "https" || !site.login_hosts.contains(&host) {
        return Err("いつもと違うサイトのため、期間を入れませんでした".into());
    }
    let args = serde_json::json!({ "host": host, "from": from, "to": to }).to_string();
    w.eval(include_str!("period.js").replace("__ARGS__", &args)).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn sync_show(app: AppHandle, id: String) -> Result<(), String> {
    let w = window(&app, &id)?;
    w.show().and_then(|_| w.set_focus()).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn sync_close(app: AppHandle, id: String) -> Result<(), String> {
    match window(&app, &id) {
        Ok(w) => w.destroy().map_err(|e| e.to_string()),
        Err(_) => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::allowed;

    #[test]
    fn only_rakuten_https() {
        let ok = |u: &str| allowed(&u.parse().unwrap());
        assert!(ok("https://fes.rakuten-bank.co.jp/x"));
        assert!(ok("https://login.account.rakuten.com/"));
        assert!(!ok("http://www.rakuten-card.co.jp/"));
        assert!(!ok("https://evilrakuten.com/"));
        assert!(!ok("https://rakuten.com.example.org/"));
        assert!(!ok("file:///C:/x"));
    }
}
