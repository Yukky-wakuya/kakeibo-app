import { describe, expect, it } from "vitest";
import { moveItem, restoreOrder } from "./navigation";

describe("左の一覧の並び（011 US2）", () => {
  const ids = ["a", "b", "c"];
  it("保存した並びに戻し、知らない画面は捨て、新しい画面は最後に足す", () => {
    expect(restoreOrder('["c","x","a","c"]', ids)).toEqual(["c", "a", "b"]);
  });
  it("保存がない・壊れているときは初期の並び", () => {
    for (const saved of [null, "", "{", "{}"]) expect(restoreOrder(saved, ids)).toEqual(ids);
  });
  it("指定した位置へ動かす（端を越えない）", () => {
    expect(moveItem(ids, "a", 2)).toEqual(["b", "c", "a"]);
    expect(moveItem(ids, "c", 0)).toEqual(["c", "a", "b"]);
    expect(moveItem(ids, "a", -1)).toEqual(ids);
  });
});
