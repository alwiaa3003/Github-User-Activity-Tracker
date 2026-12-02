// Auth.js (NextAuth v5) configuration: "Sign in with GitHub".
//
// Sessions are JWTs stored in an encrypted, httpOnly cookie (no session table).
// On first sign-in we create/update the user row and keep the user's GitHub
// OAuth access token inside that encrypted cookie. The token is only ever read
// on the server (see src/server/session.ts); the `session` callback below
// deliberately leaves it out, so it never reaches the browser.
import NextAuth, { type DefaultSession } from "next-auth";
import GitHub from "next-auth/providers/github";
import { z } from "zod";
import { db } from "@/server/db";

declare module "next-auth" {
  interface Session {
    user: { id: string; login: string } & DefaultSession["user"];
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    userId?: string;
    login?: string;
    /** GitHub OAuth token. Server-side only; never copied into the session. */
    githubAccessToken?: string;
  }
}

// The fields we use from GitHub's /user response, validated before use.
const githubProfileSchema = z.object({
  id: z.number(),
  login: z.string(),
  name: z.string().nullish(),
  email: z.string().nullish(),
  avatar_url: z.string().nullish(),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  // Reads AUTH_GITHUB_ID and AUTH_GITHUB_SECRET from the environment.
  // Default scopes (read:user, user:email) are enough: we only read public data.
  providers: [GitHub],
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: "/signin", error: "/signin" },
  // Trust the Host header (needed behind Vercel/Docker proxies).
  trustHost: true,
  callbacks: {
    async jwt({ token, account, profile }) {
      // `account` and `profile` are only present right after signing in.
      if (account?.provider === "github" && profile) {
        const gh = githubProfileSchema.parse(profile);
        const user = await db.users.upsertUserFromGithub({
          githubId: gh.id,
          login: gh.login,
          name: gh.name ?? null,
          email: gh.email ?? null,
          avatarUrl: gh.avatar_url ?? null,
        });
        token.userId = user.id;
        token.login = user.login;
        token.githubAccessToken = account.access_token;
      }
      return token;
    },
    session({ session, token }) {
      // Only non-secret fields are exposed to the browser.
      if (token.userId) session.user.id = token.userId;
      if (token.login) session.user.login = token.login;
      return session;
    },
  },
});
