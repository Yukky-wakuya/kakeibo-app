import { describe, expect, it } from "vitest";
import { addDays, isDate, monthPeriod, previousWeek, weekOf } from "../src";

describe("日付の計算", () => {
  it("月曜から日曜を 1 週とし、月・年をまたぐ", () => {
    const week = { from: "2026-12-21", to: "2026-12-27" };
    for (let i = 0; i < 7; i++) expect(weekOf(addDays("2026-12-21", i))).toEqual(week);
    expect(weekOf("2027-01-01")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
    expect(previousWeek("2027-01-04")).toEqual({ from: "2026-12-28", to: "2027-01-03" });
  });
  it("月の末日（うるう年を含む）", () => {
    expect(monthPeriod("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthPeriod("2026-12").to).toBe("2026-12-31");
  });
  it("実在しない日付・違う形式は認めない", () => {
    expect(isDate("2028-02-29")).toBe(true);
    for (const s of ["2026-02-29", "2026-13-01", "2026/01/01", "2026-1-1", ""]) expect(isDate(s)).toBe(false);
  });
});
