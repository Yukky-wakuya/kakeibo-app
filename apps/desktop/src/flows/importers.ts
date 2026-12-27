import {
  MappedCsvImporter,
  type MappingDefinition,
  PRESET_DEFINITIONS,
  validateDefinition,
} from "@oiko/adapter-mapped-csv";
import { ZaimCsvImporter } from "@oiko/adapter-zaim-csv";
import type { Importer, LedgerRepository } from "@oiko/core";

export type DefinitionOrigin = "preset" | "user" | "override";

export interface LoadedDefinition {
  definition: MappingDefinition;
  origin: DefinitionOrigin;
  /** 保存された定義が読めない・不正な場合の理由 */
  problem?: string;
}

/** 同梱の定義と利用者の定義をまとめる。同じ id の利用者の定義は同梱のものを上書きする */
export async function loadDefinitions(repo: LedgerRepository): Promise<LoadedDefinition[]> {
  const stored = await repo.listImportDefinitions();
  const user: LoadedDefinition[] = stored.map((s) => {
    try {
      const definition = JSON.parse(s.body) as MappingDefinition;
      const problems = validateDefinition(definition);
      const origin = PRESET_DEFINITIONS.some((p) => p.id === s.id) ? "override" : "user";
      return { definition, origin, problem: problems.length ? problems.join(" / ") : undefined };
    } catch {
      return {
        definition: { id: s.id, name: s.name, account: "", columns: { date: "" } },
        origin: "user",
        problem: "保存された定義を読めません",
      };
    }
  });
  const presets = PRESET_DEFINITIONS.filter((p) => !user.some((u) => u.definition.id === p.id)).map(
    (definition) => ({ definition, origin: "preset" as const }),
  );
  return [...user, ...presets];
}

/** 判別の順: Zaim → 利用者の定義 → 同梱の定義 */
export async function loadImporters(repo: LedgerRepository): Promise<Importer[]> {
  const defs = await loadDefinitions(repo);
  return [
    new ZaimCsvImporter(),
    ...defs.filter((d) => !d.problem).map((d) => new MappedCsvImporter(d.definition)),
  ];
}
