//! 楽天銀行の合言葉認証。支店番号・口座番号と、質問ごとの答えを資格情報ストアに置く。
//! 画面側には質問だけを返し、答えは返さない。サイトには、聞かれた質問の答えだけを渡す。

use super::{eval, site, window};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use tauri::AppHandle;

const SITE: &str = "rakuten-bank";
const KEY: &str = "rakuten-bank-passphrase";

#[derive(Serialize, Deserialize)]
struct Answer {
    question: String,
    answer: String,
}

#[derive(Serialize, Deserialize, Default)]
struct Saved {
    branch: String,
    account: String,
    answers: Vec<Answer>,
}

#[derive(Serialize)]
struct Fill<'a> {
    host: &'a str,
    branch: &'a str,
    account: &'a str,
    answers: BTreeMap<&'a str, &'a str>,
}

/// 句読点・記号・空白の違いを無視して質問を比べるためのキー
fn question_key(question: &str) -> String {
    question.chars().filter(|c| c.is_alphanumeric()).collect()
}

fn digits(value: &str, len: usize) -> bool {
    value.len() == len && value.bytes().all(|b| b.is_ascii_digit())
}

fn hiragana(value: &str) -> bool {
    (2..=30).contains(&value.chars().count()) && value.chars().all(|c| matches!(c, 'ぁ'..='ゖ' | 'ー'))
}

impl Saved {
    fn load() -> Result<Option<Self>, String> {
        crate::secrets::read(KEY)?
            .map(|s| serde_json::from_str(&s).map_err(|_| "合言葉の登録を読めません".into()))
            .transpose()
    }

    /// 空の番号は今の登録を残す。同じ質問は答えを置き換え、新しい質問は足す
    fn merge(&mut self, input: Self) -> Result<(), String> {
        for (new, old, len, name) in [
            (input.branch, &mut self.branch, 3, "支店番号"),
            (input.account, &mut self.account, 7, "口座番号"),
        ] {
            if !new.is_empty() {
                *old = new;
            }
            if !digits(old, len) {
                return Err(format!("{name}は半角数字 {len} 桁で入力してください"));
            }
        }
        for a in input.answers {
            let key = question_key(&a.question);
            if key.is_empty() {
                return Err("質問を入力してください".into());
            }
            if !hiragana(&a.answer) {
                return Err("合言葉は全角ひらがな 2〜30 文字で入力してください".into());
            }
            self.answers.retain(|x| question_key(&x.question) != key);
            self.answers.push(a);
        }
        if self.answers.is_empty() {
            return Err("質問と合言葉を 1 つ以上入力してください".into());
        }
        Ok(())
    }

    /// 聞かれた質問の答えだけを選ぶ。登録のない質問があれば、その質問を返す
    fn pick<'a>(&'a self, asked: &'a [String]) -> Result<BTreeMap<&'a str, &'a str>, &'a str> {
        asked
            .iter()
            .map(|q| {
                let key = question_key(q);
                let found = self.answers.iter().find(|a| question_key(&a.question) == key);
                found.map(|a| (q.as_str(), a.answer.as_str())).ok_or(q.as_str())
            })
            .collect()
    }
}

/// 登録済みの質問。登録がなければ null
#[tauri::command(async)]
pub fn passphrase_questions() -> Result<Option<Vec<String>>, String> {
    Ok(Saved::load()?.map(|s| s.answers.into_iter().map(|a| a.question).collect()))
}

#[tauri::command(async)]
pub fn passphrase_save(
    branch: String,
    account: String,
    answers: Vec<(String, String)>,
) -> Result<(), String> {
    let mut saved = Saved::load()?.unwrap_or_default();
    let answers = answers.into_iter().map(|(question, answer)| Answer { question, answer }).collect();
    saved.merge(Saved { branch, account, answers })?;
    let json = serde_json::to_string(&saved).map_err(|e| e.to_string())?;
    crate::secrets::secret_set(KEY.into(), json)
}

/// 開いている合言葉認証の画面に答えて送る。答えられなければ理由を返す（何も送らない）
#[tauri::command(async)]
pub fn sync_passphrase(app: AppHandle, id: String) -> Result<Option<String>, String> {
    if id != SITE {
        return Err("合言葉に対応していないサイトです".into());
    }
    let w = window(&app, &id)?;
    let url = w.url().map_err(|e| e.to_string())?;
    let host = url.host_str().unwrap_or("");
    if url.scheme() != "https" || !site(&id)?.login_hosts.contains(&host) {
        return Ok(Some("いつもと違うサイトのため、合言葉を入れませんでした".into()));
    }
    let Some(saved) = Saved::load()? else {
        return Ok(Some("合言葉が登録されていません".into()));
    };
    let script = |args: &str| include_str!("passphrase.js").replace("__ARGS__", args);
    let asked: Option<Vec<String>> =
        eval(&w, script("null")).ok().and_then(|v| serde_json::from_str(&v).ok()).flatten();
    let Some(asked) = asked else {
        return Ok(Some("合言葉の画面を読み取れませんでした".into()));
    };
    let answers = match saved.pick(&asked) {
        Ok(answers) => answers,
        Err(question) => return Ok(Some(format!("合言葉の質問「{question}」が登録されていません"))),
    };
    let fill = Fill { host, branch: &saved.branch, account: &saved.account, answers };
    let json = serde_json::to_string(&fill).map_err(|e| e.to_string())?;
    let sent = eval(&w, script(&json)).is_ok_and(|v| v == "true");
    Ok((!sent).then(|| "合言葉を入力できませんでした".into()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn input(branch: &str, account: &str, answers: &[(&str, &str)]) -> Saved {
        Saved {
            branch: branch.into(),
            account: account.into(),
            answers: answers
                .iter()
                .map(|(q, a)| Answer { question: (*q).into(), answer: (*a).into() })
                .collect(),
        }
    }

    #[test]
    fn merges_and_picks_only_asked_answers() {
        let mut saved = Saved::default();
        saved.merge(input("001", "1234567", &[("ペットの名前は？", "ぽち")])).unwrap();
        saved.merge(input("", "", &[("ペットの名前は?", "たま"), ("好きな色は？", "あお")])).unwrap();
        assert_eq!((saved.branch.as_str(), saved.answers.len()), ("001", 2));
        let asked = ["ペットの名前は?".to_string()];
        let picked = saved.pick(&asked).unwrap();
        assert_eq!(picked.into_iter().collect::<Vec<_>>(), [("ペットの名前は?", "たま")]);
        assert_eq!(saved.pick(&["出身地は?".to_string()]), Err("出身地は?"));
    }

    #[test]
    fn rejects_invalid_input() {
        let ok = [("質問は？", "こたえ")];
        for bad in [
            input("", "1234567", &ok),
            input("0011", "1234567", &ok),
            input("001", "１２３４５６７", &ok),
            input("001", "1234567", &[]),
            input("001", "1234567", &[("？", "こたえ")]),
            input("001", "1234567", &[("質問は？", "コタエ")]),
            input("001", "1234567", &[("質問は？", "あ")]),
        ] {
            assert!(Saved::default().merge(bad).is_err());
        }
    }
}
