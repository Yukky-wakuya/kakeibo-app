# Data Model: 001

金額はすべて整数円。日付は `YYYY-MM-DD` の文字列。

## sources（取込元）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| kind | TEXT UNIQUE | 取込元の種類（例 `zaim-csv`） |
| label | TEXT | 表示名 |

## import_batches（取込バッチ）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| source_id | INTEGER FK | |
| file_name | TEXT | |
| imported_at | TEXT | ISO 日時 |
| new_count / existing_count / error_count | INTEGER | 結果件数 |

## raw_entries（生明細・不変）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| source_id | INTEGER FK | |
| batch_id | INTEGER FK | 最初に取り込んだバッチ |
| content_key | TEXT | 16 列の SHA-256 |
| occurrence | INTEGER | 同一内容キー内の出現順（1〜） |
| payload | TEXT | 元の列値（JSON 配列） |
| UNIQUE | (source_id, content_key, occurrence) | 冪等性の担保 |

## accounts（口座）
| id | INTEGER PK |  |
|---|---|---|
| name | TEXT UNIQUE | Zaim の支払元・入金先の名前 |

## categories（カテゴリ）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| kind | TEXT | `expense` / `income` |
| parent_id | INTEGER NULL FK | NULL なら大カテゴリ |
| name | TEXT | |
| sort_order | INTEGER | |
| hidden | INTEGER | 0/1 |
| UNIQUE | (kind, parent_id, name) | |

## persons（負担者）
| id | INTEGER PK | |
|---|---|---|
| name | TEXT UNIQUE | |
| sort_order | INTEGER | |

## person_rules（負担者ルール）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| field | TEXT | `account` / `store` / `category` / `subcategory` / `tag` / `item` |
| match | TEXT | `exact` / `contains` |
| pattern | TEXT | |
| person_id | INTEGER FK | |
| priority | INTEGER | 小さいほど優先 |

## transactions（取引）
| 列 | 型 | 説明 |
|---|---|---|
| id | INTEGER PK | |
| raw_entry_id | INTEGER FK UNIQUE | 元の生明細 |
| kind | TEXT | `payment` / `income` / `transfer` / `balance` |
| date | TEXT | |
| amount | INTEGER | 種類に応じた金額（支出・収入・振替・残高調整のいずれか） |
| from_account_id | INTEGER NULL | 支払元 |
| to_account_id | INTEGER NULL | 入金先 |
| category_id | INTEGER NULL | 大カテゴリまたは内訳 |
| item / memo / store | TEXT | |
| currency | TEXT | 例 `JPY` |
| original_amount | INTEGER | 通貨変換前の金額 |
| include_in_totals | INTEGER | 0/1（Zaim の「集計の設定」） |
| person_id | INTEGER NULL | |
| person_manual | INTEGER | 1 なら手動設定（ルール対象外） |

### 規則
- 収支集計の対象 = `include_in_totals = 1` かつ `kind IN ('payment','income')`。
- `kind = 'balance'` は一覧に表示するが集計しない。
- 取引の編集は transactions のみを更新し、raw_entries は変更しない。
