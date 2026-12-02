import Link from "next/link";
import { auth, signOut } from "@/auth";
import { siteConfig } from "@/lib/site";

// Top bar with navigation and the signed-in user. Server component.
export async function SiteHeader() {
  const session = await auth();
  const user = session?.user;

  return (
    <header className="border-b border-zinc-200 bg-white/80 backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/80">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center justify-between gap-4 px-4">
        <Link href="/" className="shrink-0 font-semibold tracking-tight whitespace-nowrap" aria-label={siteConfig.name}>
          <span className="hidden md:inline">{siteConfig.name}</span>
          <span className="md:hidden">Activity Tracker</span>
        </Link>
        {user && (
          <nav className="flex items-center gap-3 text-sm whitespace-nowrap sm:gap-4">
            <Link href="/" className="hidden hover:underline sm:inline">Dashboard</Link>
            <Link href="/chat" className="hover:underline">Chat</Link>
            <Link href="/billing" className="hover:underline">Plan</Link>
            <span className="hidden items-center gap-2 text-zinc-600 sm:flex dark:text-zinc-400">
              {user.image && (
                // eslint-disable-next-line @next/next/no-img-element -- tiny avatar, no optimization needed
                <img src={user.image} alt="" width={24} height={24} className="rounded-full" />
              )}
              {user.login}
            </span>
            <form
              action={async () => {
                "use server";
                await signOut({ redirectTo: "/signin" });
              }}
            >
              <button type="submit" className="rounded-md border border-zinc-300 px-3 py-1 hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Sign out
              </button>
            </form>
          </nav>
        )}
      </div>
    </header>
  );
}
