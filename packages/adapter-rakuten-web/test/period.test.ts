import { expect, it } from "vitest";
import { downloadPeriod } from "../src";

it("先月の初日から昨日まで。前回が古ければ前回の日から", () => {
  expect(downloadPeriod("2027-01-02", null)).toEqual({ from: "2026-12-01", to: "2027-01-01" });
  expect(downloadPeriod("2027-01-01", "2026-12-31")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  expect(downloadPeriod("2027-03-31", "2026-11-20")).toEqual({ from: "2026-11-20", to: "2027-03-30" });
});
