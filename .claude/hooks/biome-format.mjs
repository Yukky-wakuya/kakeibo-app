// Claude Code の PostToolUse フック: 編集したファイルを Biome で整形・自動修正する。
import { spawnSync } from "node:child_process";
import { relative, resolve } from "node:path";

let input = "";
for await (const chunk of process.stdin) input += chunk;
const file = JSON.parse(input || "{}")?.tool_input?.file_path;
const root = process.env.CLAUDE_PROJECT_DIR ?? process.cwd();
if (typeof file === "string" && /\.(m?[jt]sx?|json|css)$/.test(file)) {
  const rel = relative(root, resolve(file));
  if (!rel.startsWith("..") && !/^(\.specify|\.claude|specs)[\\/]/.test(rel)) {
    if (!/["&|<>^%]/.test(rel)) {
      spawnSync(`pnpm exec biome check --write "${rel}"`, { cwd: root, shell: true, stdio: "ignore" });
    }
  }
}
