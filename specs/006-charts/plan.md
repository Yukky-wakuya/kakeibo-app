# Implementation Plan: 月の集計のグラフ

**Branch**: `006-charts` | **Spec**: [spec.md](spec.md)

画面 `apps/desktop/src/views/ChartsView.tsx` のみ（新しい依存・ポートなし）。データは既存の
`listMonths` と `monthlySummary` を使う。

- 推移: 並べた縦棒（棒は 24px 以下、上端 4px 角丸、棒の間 2px、月の帯全体を当たり判定）
- 内訳: 横棒の一覧（値は棒の外）
- 負担者: 積み上げ縦棒（区切り 2px）
- 色: dataviz 参照パレットの先頭 5 色を固定順。白い面で検証（隣接 CVD ΔE ≥ 11.8、通常視 ΔE ≥ 20.5、
  コントラストは 3:1 未満の色があるため値のラベルと表で補う）
