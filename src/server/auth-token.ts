// Reads and decrypts the Auth.js session cookie (a JWE encrypted with
// AUTH_SECRET). Has no database access, so the proxy can use it too.
import { getToken, type JWT } from "next-auth/jwt";

/**
 * Returns the session token for this request, or null if there is no valid
 * session. Auth.js names the cookie "__Secure-authjs.session-token" on HTTPS
 * and "authjs.session-token" on plain HTTP (local dev), so both are tried.
 */
export async function readSessionToken(req: Request): Promise<JWT | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;

  for (const secureCookie of [true, false]) {
    const token = await getToken({ req, secret, secureCookie });
    if (token?.userId) return token;
  }
  return null;
}
