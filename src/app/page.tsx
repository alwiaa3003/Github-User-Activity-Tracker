import { siteConfig } from "@/lib/site";

// Temporary landing page. Replaced by the sign-in flow (Phase 3) and the
// dashboard (Phase 5).
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <h1 className="text-4xl font-semibold tracking-tight">{siteConfig.name}</h1>
      <p className="text-lg text-zinc-600 dark:text-zinc-400">{siteConfig.description}</p>
      <ul className="list-disc space-y-1 pl-5 text-zinc-700 dark:text-zinc-300">
        <li>Look up any GitHub username and see their recent pushes, PRs, issues and comments.</li>
        <li>Get an AI-written summary of what they have been working on.</li>
        <li>Ask questions in plain English, with answers that cite real commits and PRs.</li>
      </ul>
    </main>
  );
}
