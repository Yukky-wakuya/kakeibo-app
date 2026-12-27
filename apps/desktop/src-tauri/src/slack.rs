//! Slack の Incoming Webhook への送信。URL は投稿できる秘密なので、画面側には渡さない。

use std::time::Duration;
use tauri::Url;

const NOT_REGISTERED: &str = "Slack の Webhook URL が登録されていません";
const INVALID_URL: &str = "Slack の Webhook URL の形式が正しくありません";

fn webhook(saved: &str) -> Result<Url, String> {
    let url = Url::parse(saved).map_err(|_| INVALID_URL)?;
    let ok = url.scheme() == "https"
        && url.host_str() == Some("hooks.slack.com")
        && url.port().is_none()
        && url.path().starts_with("/services/");
    if ok { Ok(url) } else { Err(INVALID_URL.into()) }
}

/// 登録済みの Webhook に JSON を POST する
#[tauri::command]
pub async fn slack_post(body: String) -> Result<(), String> {
    let url = webhook(&crate::secrets::read("slack")?.ok_or(NOT_REGISTERED)?)?;
    let client = reqwest::Client::builder()
        .https_only(true)
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(20))
        .build()
        .map_err(|e| e.without_url().to_string())?;
    let response = client
        .post(url)
        .header("content-type", "application/json; charset=utf-8")
        .body(body)
        .send()
        .await
        .map_err(|e| {
            if e.is_timeout() {
                "Slack から返事がありませんでした"
            } else {
                "Slack に接続できませんでした"
            }
        })?;
    let status = response.status();
    if status.is_success() {
        return Ok(());
    }
    // no_service・channel_is_archived などの短い理由が返る
    let reason: String = response.text().await.unwrap_or_default().chars().take(100).collect();
    Err(match status.as_u16() {
        403 | 404 | 410 => {
            format!("Slack の Webhook が無効です。URL を登録し直してください（{status} {reason}）")
        }
        _ => format!("Slack に送れませんでした（{status} {reason}）"),
    })
}

#[cfg(test)]
mod tests {
    use super::webhook;

    #[test]
    fn accepts_only_slack_webhooks() {
        assert!(webhook("https://hooks.slack.com/services/T0/B0/abc").is_ok());
        for url in [
            "http://hooks.slack.com/services/T0/B0/abc",
            "https://hooks.slack.com.example.com/services/T0/B0/abc",
            "https://hooks.slack.com@example.com/services/T0/B0/abc",
            "https://hooks.slack.com:8443/services/T0/B0/abc",
            "https://hooks.slack.com/other",
            "abc",
        ] {
            assert!(webhook(url).is_err(), "{url}");
        }
    }
}
