// Sign in with Apple's tokens revoked as an account is deleted, as Apple
// asks apps that offer it (spec/sync-protocol.md, Deleting an account).
// The server keeps none of Apple's tokens, so the app asks Apple for a
// fresh authorization code just before; it is exchanged for a refresh
// token, which is revoked. Both calls are signed with a client secret: a
// JWT from the Sign in with Apple key (APPLE_SIGNIN_KEY), for the client
// the code was given to (the iOS app's bundle id, or the Services ID of
// Apple's web page, through which Android signs in), from the team
// (APNS_TEAM_ID, the team's one id).

import { decodeJwt } from "jose";
import * as z from "zod";

import { signJwt } from "./jwt";

const APPLE = "https://appleid.apple.com";

/** How long a client secret is good for: one deletion's two calls. */
const SECRET_SECONDS = 300;

/**
 * Who Apple gave a code to: the iOS app, or the Services ID of Apple's web
 * page, whose codes are taken only with the redirect URI they were asked
 * with.
 */
export type AppleClient = { id: string; redirectUri?: string };

/** What revoking came to. */
export type Revoked = "revoked" | "refused" | "unset";

/** Apple's form-encoded call, answered in JSON. */
const callApple = async (
  path: string,
  form: Record<string, string>
): Promise<{ ok: boolean; body: unknown }> => {
  const response = await fetch(`${APPLE}${path}`, {
    body: new URLSearchParams(form),
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    method: "POST",
  });
  const body: unknown = await response.json().catch(() => null);
  return { body, ok: response.ok };
};

/**
 * Apple's answer to a code exchanged: its tokens, of which a refresh token
 * is revoked rather than the access token when it gives one, and who the
 * ID token is of.
 */
const ExchangedSchema = z.object({
  access_token: z.string().optional().catch(undefined),
  id_token: z.string(),
  refresh_token: z.string().optional().catch(undefined),
});

/** Who an ID token is of: its `sub`, if it reads. */
const subjectOf = (idToken: string): string | undefined => {
  try {
    return decodeJwt(idToken).sub;
  } catch {
    return undefined;
  }
};

/**
 * Revokes Apple's tokens for the person, from `code`, given to `client`,
 * which must be of the Apple account linked (`subject`): "refused" when
 * Apple takes neither the code nor the token, or the code is another
 * account's; "unset" when this server has no Sign in with Apple key, as a
 * local one may not.
 */
export const revokeApple = async (
  env: Env,
  { client, code }: { client: AppleClient; code: string },
  subject: string
): Promise<Revoked> => {
  const key: string | undefined = env.APPLE_SIGNIN_KEY;
  const keyId: string | undefined = env.APPLE_SIGNIN_KEY_ID;
  if (key === undefined || key === "" || keyId === undefined || keyId === "") {
    return "unset";
  }
  const now = Math.floor(Date.now() / 1000);
  const app = {
    client_id: client.id,
    client_secret: await signJwt("ES256", key, keyId, {
      aud: APPLE,
      exp: now + SECRET_SECONDS,
      iat: now,
      iss: env.APNS_TEAM_ID,
      sub: client.id,
    }),
  };
  const exchanged = await callApple("/auth/token", {
    ...app,
    code,
    grant_type: "authorization_code",
    ...(client.redirectUri === undefined
      ? {}
      : { redirect_uri: client.redirectUri }),
  });
  const body = ExchangedSchema.safeParse(exchanged.body).data;
  const [hint, token] =
    body?.refresh_token === undefined
      ? ["access_token", body?.access_token]
      : ["refresh_token", body.refresh_token];
  // Apple answers straight, so its ID token needs no check of its own.
  const sameAccount =
    body !== undefined && subjectOf(body.id_token) === subject;
  if (!exchanged.ok || token === undefined || !sameAccount) {
    return "refused";
  }
  const revoked = await callApple("/auth/revoke", {
    ...app,
    token,
    token_type_hint: hint,
  });
  return revoked.ok ? "revoked" : "refused";
};
