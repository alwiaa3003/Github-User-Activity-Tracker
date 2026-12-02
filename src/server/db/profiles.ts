import "server-only";
import { query } from "./pool";
import type { GithubProfileRow } from "./types";

// Every function takes the owning userId and filters on it, so one user can
// never read or change another user's tracked profiles.

export type ProfileInput = {
  githubId: string | number;
  login: string;
  name: string | null;
  avatarUrl: string | null;
  htmlUrl: string | null;
  bio: string | null;
  publicRepos: number | null;
  followers: number | null;
  languages: Record<string, number>;
};

/** Inserts or refreshes a tracked profile and stamps last_fetched_at = now(). */
export async function upsertProfile(userId: string, p: ProfileInput): Promise<GithubProfileRow> {
  const rows = await query<GithubProfileRow>(
    `INSERT INTO github_profiles
       (user_id, github_id, login, name, avatar_url, html_url, bio, public_repos, followers, languages, last_fetched_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, now())
     ON CONFLICT (user_id, github_id) DO UPDATE
       SET login = EXCLUDED.login,
           name = EXCLUDED.name,
           avatar_url = EXCLUDED.avatar_url,
           html_url = EXCLUDED.html_url,
           bio = EXCLUDED.bio,
           public_repos = EXCLUDED.public_repos,
           followers = EXCLUDED.followers,
           languages = EXCLUDED.languages,
           last_fetched_at = now()
     RETURNING *`,
    [
      userId,
      String(p.githubId),
      p.login,
      p.name,
      p.avatarUrl,
      p.htmlUrl,
      p.bio,
      p.publicRepos,
      p.followers,
      JSON.stringify(p.languages),
    ],
  );
  return rows[0]!;
}

/** Case-insensitive lookup by GitHub username. */
export async function getProfileByLogin(
  userId: string,
  login: string,
): Promise<GithubProfileRow | null> {
  const rows = await query<GithubProfileRow>(
    "SELECT * FROM github_profiles WHERE user_id = $1 AND lower(login) = lower($2)",
    [userId, login],
  );
  return rows[0] ?? null;
}

export async function getProfileById(
  userId: string,
  profileId: string,
): Promise<GithubProfileRow | null> {
  const rows = await query<GithubProfileRow>(
    "SELECT * FROM github_profiles WHERE user_id = $1 AND id = $2",
    [userId, profileId],
  );
  return rows[0] ?? null;
}

export async function listProfiles(userId: string): Promise<GithubProfileRow[]> {
  return query<GithubProfileRow>(
    "SELECT * FROM github_profiles WHERE user_id = $1 ORDER BY last_fetched_at DESC NULLS LAST",
    [userId],
  );
}

export async function countProfiles(userId: string): Promise<number> {
  const rows = await query<{ count: number }>(
    "SELECT count(*)::int AS count FROM github_profiles WHERE user_id = $1",
    [userId],
  );
  return rows[0]?.count ?? 0;
}

/** Deletes a profile and (via ON DELETE CASCADE) its activity events. */
export async function deleteProfile(userId: string, profileId: string): Promise<boolean> {
  const rows = await query<{ id: string }>(
    "DELETE FROM github_profiles WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, profileId],
  );
  return rows.length > 0;
}
