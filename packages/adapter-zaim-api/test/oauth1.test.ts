import { describe, expect, it } from "vitest";
import { authorizationHeader, percentEncode, signatureBaseString } from "../src/oauth1";

// 公開されている OAuth 1.0a の署名例（Twitter 開発者ドキュメント "Creating a signature"）
const example = {
  method: "POST" as const,
  url: "https://api.twitter.com/1.1/statuses/update.json",
  params: { include_entities: "true", status: "Hello Ladies + Gentlemen, a signed OAuth request!" },
  consumerKey: "xvz1evFS4wEEPTGEFPHBog",
  consumerSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
  token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
  tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
  nonce: "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
  timestamp: "1318622958",
};

describe("OAuth 1.0a", () => {
  it("パーセントエンコードは RFC 3986 に従う", () => {
    expect(percentEncode("Ladies + Gentlemen!*'()")).toBe("Ladies%20%2B%20Gentlemen%21%2A%27%28%29");
    expect(percentEncode("日本")).toBe("%E6%97%A5%E6%9C%AC");
  });

  it("署名の元になる文字列はパラメータを並べ替えて連結する", () => {
    const base = signatureBaseString("get", "https://api.zaim.net/v2/home/money", {
      b: "2",
      a: "1",
      a2: "x y",
    });
    expect(base).toBe("GET&https%3A%2F%2Fapi.zaim.net%2Fv2%2Fhome%2Fmoney&a%3D1%26a2%3Dx%2520y%26b%3D2");
  });

  it("公開されているテストベクタと同じ署名になる", async () => {
    const header = await authorizationHeader(example);
    expect(header).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
    expect(header.startsWith("OAuth ")).toBe(true);
  });
});
