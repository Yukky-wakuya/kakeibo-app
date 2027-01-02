/** スキーマの変更履歴。追加のみ行い、既存の要素は書き換えない。 */
export const MIGRATIONS: readonly string[] = [
  `
  CREATE TABLE sources (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL
  );
  CREATE TABLE import_batches (
    id INTEGER PRIMARY KEY,
    source_id INTEGER NOT NULL REFERENCES sources(id),
    file_name TEXT NOT NULL,
    imported_at TEXT NOT NULL,
    new_count INTEGER NOT NULL DEFAULT 0,
    existing_count INTEGER NOT NULL DEFAULT 0,
    error_count INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE raw_entries (
    id INTEGER PRIMARY KEY,
    source_id INTEGER NOT NULL REFERENCES sources(id),
    batch_id INTEGER NOT NULL REFERENCES import_batches(id),
    content_key TEXT NOT NULL,
    occurrence INTEGER NOT NULL,
    payload TEXT NOT NULL,
    UNIQUE (source_id, content_key, occurrence)
  );
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE
  );
  CREATE TABLE categories (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL CHECK (kind IN ('expense', 'income')),
    parent_id INTEGER REFERENCES categories(id),
    name TEXT NOT NULL,
    sort_order INTEGER NOT NULL DEFAULT 0,
    hidden INTEGER NOT NULL DEFAULT 0
  );
  CREATE UNIQUE INDEX categories_unique ON categories (kind, COALESCE(parent_id, 0), name);
  CREATE TABLE persons (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE person_rules (
    id INTEGER PRIMARY KEY,
    field TEXT NOT NULL,
    match TEXT NOT NULL,
    pattern TEXT NOT NULL,
    person_id INTEGER NOT NULL REFERENCES persons(id),
    priority INTEGER NOT NULL
  );
  CREATE TABLE transactions (
    id INTEGER PRIMARY KEY,
    raw_entry_id INTEGER NOT NULL UNIQUE REFERENCES raw_entries(id),
    kind TEXT NOT NULL CHECK (kind IN ('payment', 'income', 'transfer', 'balance')),
    date TEXT NOT NULL,
    amount INTEGER NOT NULL,
    from_account_id INTEGER REFERENCES accounts(id),
    to_account_id INTEGER REFERENCES accounts(id),
    category_id INTEGER REFERENCES categories(id),
    item TEXT NOT NULL DEFAULT '',
    memo TEXT NOT NULL DEFAULT '',
    store TEXT NOT NULL DEFAULT '',
    currency TEXT NOT NULL DEFAULT 'JPY',
    original_amount INTEGER NOT NULL DEFAULT 0,
    include_in_totals INTEGER NOT NULL DEFAULT 1,
    person_id INTEGER REFERENCES persons(id),
    person_manual INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX transactions_date ON transactions (date);
  CREATE INDEX transactions_category ON transactions (category_id);
  CREATE INDEX transactions_person ON transactions (person_id);
  `,
  // 002: 照合ルールと組（重なり・重複・振替）
  `
  CREATE TABLE reconcile_rules (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    detail_account_id INTEGER NOT NULL REFERENCES accounts(id),
    charge_account_id INTEGER NOT NULL REFERENCES accounts(id),
    charge_store_pattern TEXT NOT NULL DEFAULT '',
    window_days INTEGER NOT NULL DEFAULT 7,
    prefer TEXT NOT NULL CHECK (prefer IN ('detail', 'charge'))
  );
  CREATE TABLE links (
    id INTEGER PRIMARY KEY,
    kind TEXT NOT NULL,
    counted_role TEXT NOT NULL,
    rule_id INTEGER,
    created_at TEXT NOT NULL
  );
  CREATE TABLE link_members (
    link_id INTEGER NOT NULL REFERENCES links(id),
    transaction_id INTEGER NOT NULL UNIQUE REFERENCES transactions(id),
    role TEXT NOT NULL
  );
  CREATE INDEX link_members_link ON link_members (link_id);
  `,
  // 003: 利用者が作った取込形式
  `
  CREATE TABLE import_definitions (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    body TEXT NOT NULL
  );
  `,
  // 004: 振替ルールと、ルールが作った組の対応
  `
  CREATE TABLE transfer_rules (
    id INTEGER PRIMARY KEY,
    store_pattern TEXT NOT NULL,
    account_id INTEGER REFERENCES accounts(id)
  );
  CREATE TABLE link_sources (
    link_id INTEGER PRIMARY KEY REFERENCES links(id),
    transfer_rule_id INTEGER NOT NULL
  );
  `,
  // 005: 外部サービス（Zaim API）との同期の対応表
  `
  CREATE TABLE sync_links (
    provider TEXT NOT NULL,
    transaction_id INTEGER REFERENCES transactions(id),
    remote_id TEXT NOT NULL,
    synced_at TEXT NOT NULL,
    PRIMARY KEY (provider, remote_id)
  );
  `,
  // 007: カテゴリの色・アイコン、口座の基準残高（負担者のテーブル・列は使わなくなったが残す）
  `
  ALTER TABLE categories ADD COLUMN color TEXT;
  ALTER TABLE categories ADD COLUMN icon TEXT;
  CREATE TABLE account_balances (
    account_id INTEGER PRIMARY KEY REFERENCES accounts(id),
    as_of TEXT NOT NULL,
    amount INTEGER NOT NULL
  );
  `,
  // 009: お店の分類ルール（category_id が NULL = AI が判断できなかった）と、秘密でない設定
  `
  CREATE TABLE category_rules (
    store_key TEXT NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('payment', 'income')),
    store TEXT NOT NULL,
    category_id INTEGER REFERENCES categories(id),
    origin TEXT NOT NULL CHECK (origin IN ('user', 'ai')),
    PRIMARY KEY (store_key, kind)
  );
  CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  `,
  // 011: 大カテゴリの月の予算（円。NULL = 予算なし）
  `
  ALTER TABLE categories ADD COLUMN budget INTEGER;
  `,
  // 017: 直した取引の元の日付（NULL = 直していない）と、いつも集計から外すルール
  `
  ALTER TABLE transactions ADD COLUMN original_date TEXT;
  CREATE TABLE exclusion_rules (
    id INTEGER PRIMARY KEY,
    kind TEXT CHECK (kind IN ('payment', 'income')),
    category_id INTEGER REFERENCES categories(id),
    account_id INTEGER REFERENCES accounts(id),
    store_pattern TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE exclusion_rule_stores (
    rule_id INTEGER NOT NULL REFERENCES exclusion_rules(id),
    store TEXT NOT NULL,
    PRIMARY KEY (rule_id, store)
  );
  `,
  // 018: 直した取引の元のお店・品目（NULL = 直していない）
  `
  ALTER TABLE transactions ADD COLUMN original_store TEXT;
  ALTER TABLE transactions ADD COLUMN original_item TEXT;
  `,
  // 019: 通販の明細は品目で分類する。class_text が分類に使う名前（お店か品目）
  `
  ALTER TABLE transactions ADD COLUMN by_item INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE transactions ADD COLUMN class_text TEXT
    GENERATED ALWAYS AS (CASE WHEN by_item = 1 AND item <> '' THEN item ELSE store END) VIRTUAL;
  `,
];
