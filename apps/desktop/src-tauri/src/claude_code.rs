//! 利用者の PC に入っている Claude Code の呼び出し。契約（Pro・Max など）の利用枠を使うため、
//! API の料金がかかる認証は環境変数・設定ファイルのどちらからも使わせない。
//! ログインの情報には触れず、ログインは Claude Code 自身に任せる。

use serde::{Deserialize, Serialize};
use std::{
    env,
    path::{Path, PathBuf},
    process::{Output, Stdio},
    time::Duration,
};
use tokio::{io::AsyncWriteExt, process::Command, time::timeout};

const STATUS_TIMEOUT: Duration = Duration::from_secs(20);
const ASK_TIMEOUT: Duration = Duration::from_secs(180);
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "kebab-case")]
pub enum Status {
    /// Claude Code が見つからない
    Missing,
    /// ログインしていない
    SignedOut,
    /// 契約ではなく、API キーなど別料金になりうる認証を使っている
    NotPlan,
    Ready,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Auth {
    logged_in: bool,
    auth_method: String,
    api_provider: String,
}

#[derive(Deserialize)]
pub struct Request {
    model: String,
    effort: String,
    system: String,
    content: String,
    schema: Option<serde_json::Value>,
}

/// PATH と、公式のインストーラーが置く場所から探す（引数を安全に渡せない .cmd は使わない）
fn find() -> Option<PathBuf> {
    let name = if cfg!(windows) { "claude.exe" } else { "claude" };
    let path = env::var_os("PATH").unwrap_or_default();
    env::split_paths(&path)
        .chain(env::home_dir().map(|home| home.join(".local").join("bin")))
        .filter(|dir| dir.is_absolute())
        .map(|dir| dir.join(name))
        .find(|file| file.is_file())
}

/// 認証や接続先を変える環境変数か。ログインの置き場所（CLAUDE_CONFIG_DIR）だけは引き継ぐ
fn is_override(name: &str) -> bool {
    let name = name.to_ascii_uppercase();
    (name.starts_with("ANTHROPIC_") || name.starts_with("CLAUDE")) && name != "CLAUDE_CONFIG_DIR"
}

fn command(exe: &Path) -> Command {
    let mut command = Command::new(exe);
    for (name, _) in env::vars_os() {
        if name.to_str().is_some_and(is_override) {
            command.env_remove(name);
        }
    }
    command.current_dir(env::temp_dir()).kill_on_drop(true);
    #[cfg(windows)]
    command.creation_flags(CREATE_NO_WINDOW);
    command
}

async fn run(mut command: Command, input: &str, limit: Duration) -> Result<Output, String> {
    let failed = |e: std::io::Error| format!("Claude Code を実行できませんでした: {e}");
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(failed)?;
    let stdin = child.stdin.take();
    let work = async {
        // 書き込みと読み取りを同時に進め、先に終了された場合も、終了の理由のほうを伝える
        let write = async {
            if let Some(mut stdin) = stdin {
                let _ = stdin.write_all(input.as_bytes()).await;
            }
        };
        tokio::join!(write, child.wait_with_output()).1
    };
    timeout(limit, work).await.map_err(|_| "Claude Code から時間内に返事がありませんでした")?.map_err(failed)
}

fn parse_status(stdout: &[u8]) -> Result<Status, String> {
    let auth: Auth = serde_json::from_slice(stdout)
        .map_err(|_| "Claude Code のログインの状態を確認できませんでした。Claude Code を更新してください")?;
    Ok(if !auth.logged_in {
        Status::SignedOut
    } else if auth.auth_method == "claude.ai" && auth.api_provider == "firstParty" {
        Status::Ready
    } else {
        Status::NotPlan
    })
}

async fn status(exe: &Path) -> Result<Status, String> {
    let mut command = command(exe);
    command.args(["auth", "status", "--json"]);
    parse_status(&run(command, "", STATUS_TIMEOUT).await?.stdout)
}

/// 道具・設定ファイル・拡張・会話の保存をすべて止め、1 回だけ答えさせる引数
fn arguments(request: &Request) -> Vec<String> {
    let mut args: Vec<String> = [
        "-p",
        "--output-format",
        "json",
        "--safe-mode",
        "--restricted",
        "--setting-sources",
        "",
        "--strict-mcp-config",
        "--tools",
        "",
        "--no-session-persistence",
        "--model",
        &request.model,
        "--effort",
        &request.effort,
        "--system-prompt",
        &request.system,
    ]
    .map(String::from)
    .into();
    if let Some(schema) = &request.schema {
        args.extend(["--json-schema".into(), schema.to_string()]);
    }
    args
}

#[tauri::command]
pub async fn claude_plan_status() -> Result<Status, String> {
    match find() {
        Some(exe) => status(&exe).await,
        None => Ok(Status::Missing),
    }
}

/// 契約のログインを確かめてから 1 回だけ聞き、Claude Code が書いた JSON をそのまま返す
#[tauri::command]
pub async fn claude_plan_ask(request: Request) -> Result<String, String> {
    let exe = find().ok_or("Claude Code が見つかりません")?;
    match status(&exe).await? {
        Status::Ready => {}
        Status::NotPlan => {
            return Err(
                "Claude Code が契約以外の認証（API キーなど）を使う設定のため、料金がかからないよう止めました"
                    .into(),
            );
        }
        _ => {
            return Err(
                "Claude Code にログインしていません。ターミナルで claude auth login を実行してください"
                    .into(),
            );
        }
    }
    let mut command = command(&exe);
    command.args(arguments(&request));
    let output = run(command, &request.content, ASK_TIMEOUT).await?;
    // 失敗したときも、理由は標準出力の JSON に入る。引数の誤りなどのときだけ標準エラーに出る
    let stdout = String::from_utf8_lossy(&output.stdout).trim().to_owned();
    if stdout.is_empty() {
        let reason: String = String::from_utf8_lossy(&output.stderr).trim().chars().take(300).collect();
        return Err(format!("Claude Code のエラー: {reason}"));
    }
    Ok(stdout)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn removes_credentials_from_environment() {
        for name in [
            "ANTHROPIC_API_KEY",
            "anthropic_auth_token",
            "ANTHROPIC_BASE_URL",
            "ANTHROPIC_PROFILE",
            "CLAUDE_CODE_USE_BEDROCK",
            "CLAUDECODE",
        ] {
            assert!(is_override(name), "{name}");
        }
        for name in ["CLAUDE_CONFIG_DIR", "PATH", "USERPROFILE"] {
            assert!(!is_override(name), "{name}");
        }
    }

    #[test]
    fn only_plan_login_is_ready() {
        let parse = |logged_in: bool, method: &str, provider: &str| {
            let json = serde_json::json!({
                "loggedIn": logged_in, "authMethod": method, "apiProvider": provider
            });
            parse_status(json.to_string().as_bytes()).unwrap()
        };
        assert_eq!(parse(true, "claude.ai", "firstParty"), Status::Ready);
        assert_eq!(parse(false, "none", "firstParty"), Status::SignedOut);
        assert_eq!(parse(true, "api_key", "firstParty"), Status::NotPlan);
        assert_eq!(parse(true, "claude.ai", "bedrock"), Status::NotPlan);
        assert!(parse_status(b"{}").is_err());
    }

    #[test]
    fn asks_without_tools_or_settings() {
        let args = arguments(&Request {
            model: "m".into(),
            effort: "low".into(),
            system: "s".into(),
            content: "お店".into(),
            schema: Some(serde_json::json!({ "type": "object" })),
        });
        for pair in [["--tools", ""], ["--setting-sources", ""]] {
            assert!(args.windows(2).any(|w| w == pair), "{pair:?}");
        }
        assert!(args.contains(&"--no-session-persistence".into()));
        assert_eq!(args.last().unwrap(), r#"{"type":"object"}"#);
        // 家計の内容は、ほかのプログラムから見える引数ではなく標準入力で渡す
        assert!(!args.contains(&"お店".into()));
    }

    /// 実際の Claude Code と契約の利用枠を使う: cargo test -- --ignored
    #[test]
    #[ignore]
    fn asks_real_claude_code() {
        let schema = serde_json::json!({
            "type": "object",
            "properties": { "category": { "type": "integer" } },
            "required": ["category"],
            "additionalProperties": false
        });
        let output = tauri::async_runtime::block_on(claude_plan_ask(Request {
            model: "claude-haiku-5-5".into(),
            effort: "low".into(),
            system: "お店を分類する。\n\"食費\" は 3、分からなければ 0。".into(),
            content: "スーパーみどり".into(),
            schema: Some(schema),
        }))
        .unwrap();
        let json: serde_json::Value = serde_json::from_str(&output).unwrap();
        assert_eq!(json["structured_output"]["category"], 3, "{output}");
    }
}
