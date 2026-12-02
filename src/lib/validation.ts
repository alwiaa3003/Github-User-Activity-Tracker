// zod schemas for every input the API accepts. Shared by server and client
// (the client uses them for instant form feedback; the server re-validates).
import { z } from "zod";

/**
 * GitHub usernames: 1-39 characters, letters, digits and single hyphens,
 * cannot start or end with a hyphen.
 */
export const githubUsername = z
  .string()
  .trim()
  .min(1, "Enter a GitHub username")
  .max(39, "GitHub usernames are at most 39 characters")
  .regex(
    /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9]))*$/,
    "Not a valid GitHub username (letters, digits and single hyphens only)",
  );

export const createProfileBody = z.object({ username: githubUsername });

export const profileParams = z.object({ login: githubUsername });

export const uuidParam = z.object({ id: z.uuid("Invalid id") });

export const CHAT_MESSAGE_MAX_CHARS = 2000;

export const chatBody = z.object({
  conversationId: z.uuid().optional(),
  message: z
    .string()
    .trim()
    .min(1, "Type a message")
    .max(CHAT_MESSAGE_MAX_CHARS, `Messages are limited to ${CHAT_MESSAGE_MAX_CHARS} characters`),
});

export const searchBody = z.object({
  query: z.string().trim().min(2, "Search for at least 2 characters").max(500),
  username: githubUsername.optional(),
  limit: z.number().int().min(1).max(25).optional(),
});

/** First error message from a failed parse, for showing to a user. */
export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid input";
}
