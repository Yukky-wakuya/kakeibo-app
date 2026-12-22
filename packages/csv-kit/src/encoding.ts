export type DetectedEncoding = "utf-8" | "utf-8-bom" | "shift_jis";

export interface DecodedText {
  text: string;
  encoding: DetectedEncoding;
}

/**
 * バイト列の文字コードを判別してデコードする。
 * BOM があれば UTF-8、なければ厳格な UTF-8 デコードを試し、失敗したら Shift_JIS とみなす。
 */
export function decodeText(bytes: Uint8Array): DecodedText {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return { text: new TextDecoder("utf-8").decode(bytes.subarray(3)), encoding: "utf-8-bom" };
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(bytes), encoding: "utf-8" };
  } catch {
    return { text: new TextDecoder("shift_jis").decode(bytes), encoding: "shift_jis" };
  }
}
