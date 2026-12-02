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
    githubAccessToken?: string;
  }
}

const githubProfileSchema = z.object({
  id: z.number(),
  login: z.string(),
  name: z.string().nullish(),
  email: z.string().nullish(),
  avatar_url: z.string().nullish(),
});

export const { handlers, auth, signIn, signOut } = NextAuth({
  providers: [GitHub],
  session: { strategy: "jwt", maxAge: 7 * 24 * 60 * 60 },
  pages: { signIn: "/signin", error: "/signin" },
  trustHost: true,
  callbacks: {
    async jwt({ token, account, profile }) {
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
      if (token.userId) session.user.id = token.userId;
      if (token.login) session.user.login = token.login;
      return session;
    },
  },
});
