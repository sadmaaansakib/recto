import { describe, expect, it } from "vitest";
import { consentUrl, freshToken, redeem, SCOPE } from "../worker/google.ts";

const app = { id: "x.apps.googleusercontent.com", secret: "shh-secret" };
const reply = (status: number, body: unknown) => {
  const calls: { url: string; body: URLSearchParams }[] = [];
  const f = async (url: string, init?: RequestInit) => {
    calls.push({ url, body: new URLSearchParams(String(init?.body)) });
    return new Response(JSON.stringify(body), { status });
  };
  return { f, calls };
};

describe("connecting Google Drive", () => {
  it("asks only for the files Recto makes, and never puts the secret in the address", () => {
    const u = new URL(consentUrl(app, "https://recto.example/api/drive/callback", "abc"));
    expect(u.searchParams.get("scope")).toBe(SCOPE);
    expect([u.searchParams.get("state"), u.searchParams.get("access_type"), u.searchParams.get("redirect_uri")]).toEqual(["abc", "offline", "https://recto.example/api/drive/callback"]);
    expect(u.href).not.toContain(app.secret);
  });
  it("keeps the refresh token only when Drive was really allowed", async () => {
    const good = reply(200, { access_token: "a", refresh_token: "r", scope: SCOPE });
    expect(await redeem(app, "code", "https://x/cb", good.f)).toBe("r");
    expect(good.calls[0].body.get("grant_type")).toBe("authorization_code");
    expect(good.calls[0].body.get("client_secret")).toBe(app.secret);
    expect(await redeem(app, "code", "https://x/cb", reply(200, { access_token: "a", refresh_token: "r", scope: "openid" }).f)).toBeNull();
    expect(await redeem(app, "code", "https://x/cb", reply(400, { error: "invalid_grant" }).f)).toBeNull();
  });
  it("tells a withdrawn permission from a passing fault", async () => {
    const ok = await freshToken(app, "r", reply(200, { access_token: "a", expires_in: 3600 }).f);
    expect(ok).toMatchObject({ token: "a" });
    expect(await freshToken(app, "r", reply(400, { error: "invalid_grant" }).f)).toBe("gone");
    expect(await freshToken(app, "r", reply(503, {}).f)).toBe("later");
  });
});
