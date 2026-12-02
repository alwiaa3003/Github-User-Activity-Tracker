// Single import point for database access: `import { db } from "@/server/db"`.
import * as activity from "./activity";
import * as conversations from "./conversations";
import * as messages from "./messages";
import * as profiles from "./profiles";
import * as usage from "./usage";
import * as users from "./users";

export const db = { users, profiles, activity, conversations, messages, usage };
export { query, withTransaction, getPool } from "./pool";
export type * from "./types";
