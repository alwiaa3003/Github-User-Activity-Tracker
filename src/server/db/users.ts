import "server-only";
import { query } from "./pool";
import type { Plan, UserRow } from "./types";

export type GithubIdentity = {
  githubId: string | number;
  login: string;
  name: string | null;
  email: string | null;
  avatarUrl: string | null;
};

/**
 * Creates the user on first sign-in, or refreshes their GitHub details on later
 * sign-ins. The plan is never touched here.
 */
export async function upsertUserFromGithub(identity: GithubIdentity): Promise<UserRow> {
  const rows = await query<UserRow>(
    `INSERT INTO users (github_id, login, name, email, avatar_url)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (github_id) DO UPDATE
       SET login = EXCLUDED.login,
           name = EXCLUDED.name,
           email = EXCLUDED.email,
           avatar_url = EXCLUDED.avatar_url
     RETURNING *`,
    [String(identity.githubId), identity.login, identity.name, identity.email, identity.avatarUrl],
  );
  return rows[0]!;
}

export async function getUserById(id: string): Promise<UserRow | null> {
  const rows = await query<UserRow>("SELECT * FROM users WHERE id = $1", [id]);
  return rows[0] ?? null;
}

/** Case-insensitive lookup by GitHub username (used by the MCP server). */
export async function getUserByLogin(login: string): Promise<UserRow | null> {
  const rows = await query<UserRow>("SELECT * FROM users WHERE lower(login) = lower($1) LIMIT 1", [login]);
  return rows[0] ?? null;
}

export async function setUserPlan(id: string, plan: Plan): Promise<UserRow | null> {
  const rows = await query<UserRow>("UPDATE users SET plan = $2 WHERE id = $1 RETURNING *", [
    id,
    plan,
  ]);
  return rows[0] ?? null;
}
