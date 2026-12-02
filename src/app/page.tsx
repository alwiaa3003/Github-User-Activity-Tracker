import { auth } from "@/auth";

// Signed-in home page. Replaced by the full dashboard in Phase 5.
export default async function Home() {
  const session = await auth();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-4 px-6 py-16">
      <h1 className="text-3xl font-semibold tracking-tight">Welcome, {session?.user?.login}</h1>
      <p className="text-zinc-600 dark:text-zinc-400">The activity dashboard arrives in Phase 5.</p>
    </main>
  );
}
