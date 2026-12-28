/**
 * Google sign-in for Drive. Recto asks only for `drive.file`: it can see and
 * change files it made itself, and nothing else in the person's Drive.
 */
export type GoogleApp = { id: string; secret: string };
type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export const SCOPE = "https://www.googleapis.com/auth/drive.file";
const TOKEN_URL = "https://oauth2.googleapis.com/token";

export const consentUrl = (app: GoogleApp, redirect: string, state: string) =>
  "https://accounts.google.com/o/oauth2/v2/auth?" + new URLSearchParams({
    client_id: app.id, redirect_uri: redirect, response_type: "code", scope: SCOPE,
    // Offline and consent together make Google return a refresh token every time.
    access_type: "offline", prompt: "consent", state,
  });

const form = (fields: Record<string, string>): RequestInit => ({
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(),
});

/** Swaps the one-time code for a lasting refresh token. Null if Google or the person said no. */
export async function redeem(app: GoogleApp, code: string, redirect: string, f: Fetch = fetch): Promise<string | null> {
  const r = await f(TOKEN_URL, form({ client_id: app.id, client_secret: app.secret, code, redirect_uri: redirect, grant_type: "authorization_code" }));
  const b: any = await r.json().catch(() => null);
  if (!r.ok) console.warn("Google refused the code:", b?.error);
  return r.ok && b?.refresh_token && String(b.scope).split(" ").includes(SCOPE) ? b.refresh_token : null;
}

/** A token that works for about an hour. "gone" means the person must connect again. */
export async function freshToken(app: GoogleApp, refresh: string, f: Fetch = fetch): Promise<{ token: string; expires: number } | "gone" | "later"> {
  const r = await f(TOKEN_URL, form({ client_id: app.id, client_secret: app.secret, refresh_token: refresh, grant_type: "refresh_token" }));
  const b: any = await r.json().catch(() => null);
  if (r.ok && b?.access_token) return { token: b.access_token, expires: Date.now() + (Number(b.expires_in) || 3600) * 1000 };
  return b?.error === "invalid_grant" ? "gone" : "later";
}

export const revoke = (refresh: string, f: Fetch = fetch) =>
  f("https://oauth2.googleapis.com/revoke", form({ token: refresh })).then(() => {}, () => {});
