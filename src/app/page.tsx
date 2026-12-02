import { Dashboard } from "@/components/dashboard/dashboard";
import { githubUsername } from "@/lib/validation";

// The dashboard. `?u=<login>` selects a tracked profile (used by links from chat).
export default async function Home({ searchParams }: PageProps<"/">) {
  const { u } = await searchParams;
  const parsed = githubUsername.safeParse(typeof u === "string" ? u : "");
  return <Dashboard initialLogin={parsed.success ? parsed.data : null} />;
}
