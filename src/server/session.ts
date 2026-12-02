import "server-only";
import { readSessionToken } from "./auth-token";
import { db, type UserRow } from "./db";
import { HttpError } from "./http";

export type AuthContext = {
  user: UserRow;
  /** The signed-in user's GitHub OAuth token (null if not available). Server-side only. */
  githubToken: string | null;
};

/**
 * Every API route calls this first. It checks the session cookie and loads the
 * user from the database, throwing a 401 if either is missing.
 * (The proxy also blocks signed-out requests; this is the second line of defence.)
 */
export async function requireUser(req: Request): Promise<AuthContext> {
  const token = await readSessionToken(req);
  if (!token?.userId) {
    throw new HttpError(401, "Please sign in.", "unauthorized");
  }
  const user = await db.users.getUserById(token.userId);
  if (!user) {
    throw new HttpError(401, "Your account was not found. Please sign in again.", "unauthorized");
  }
  return { user, githubToken: token.githubAccessToken ?? null };
}
