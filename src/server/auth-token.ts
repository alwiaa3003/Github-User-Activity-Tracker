import { getToken, type JWT } from "next-auth/jwt";

export async function readSessionToken(req: Request): Promise<JWT | null> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return null;

  for (const secureCookie of [true, false]) {
    const token = await getToken({ req, secret, secureCookie });
    if (token?.userId) return token;
  }
  return null;
}
