/** 依存方向を機械的に強制する（憲章 I: ポートとアダプター） */
module.exports = {
  forbidden: [
    {
      name: "core-is-pure",
      comment: "core は他の Oiko パッケージや I/O 系モジュールに依存してはならない",
      severity: "error",
      from: { path: "^packages/core/src" },
      to: { path: "^(packages/(?!core/)|apps/)|^node:(fs|sqlite|path|child_process|net|http)" },
    },
    {
      name: "csv-kit-is-standalone",
      severity: "error",
      from: { path: "^packages/csv-kit/src" },
      to: { path: "^(packages/(?!csv-kit/)|apps/)" },
    },
    {
      name: "adapters-do-not-depend-on-each-other",
      comment: "アダプター同士・アプリへの依存は禁止（core と csv-kit のみ可）",
      severity: "error",
      from: { path: "^packages/(adapter-[^/]+|storage-[^/]+)/src" },
      to: { path: "^(packages/(adapter-|storage-)|apps/)", pathNot: "^packages/$1/" },
    },
    {
      name: "no-unresolvable",
      comment: "解決できない import（未宣言のパッケージへの依存など）は禁止",
      severity: "error",
      from: {},
      to: { couldNotResolve: true },
    },
    {
      name: "no-circular",
      severity: "error",
      from: {},
      to: { circular: true },
    },
  ],
  options: {
    doNotFollow: { path: "node_modules" },
    exclude: { path: "(^|/)(test|e2e|dist|src-tauri)/|\\.d\\.ts$" },
    tsPreCompilationDeps: true,
    combinedDependencies: true,
    preserveSymlinks: false,
    enhancedResolveOptions: { exportsFields: ["exports"], conditionNames: ["import", "default"] },
  },
};
