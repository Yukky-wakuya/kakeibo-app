import type { SettingsRepository } from "@oiko/core";
import type { SqlDriver } from "./driver";

export function settingStore(db: SqlDriver): SettingsRepository {
  async function getSetting(key: string): Promise<string | null> {
    const [row] = await db.select<{ value: string }>("SELECT value FROM settings WHERE key = ?", [key]);
    return row?.value ?? null;
  }

  async function setSetting(key: string, value: string): Promise<void> {
    await db.execute(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
      [key, value],
    );
  }

  return { getSetting, setSetting };
}
