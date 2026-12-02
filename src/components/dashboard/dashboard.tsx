"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { apiFetch, errorMessage } from "@/lib/api-client";
import type { DashboardData, ProfileSummary, RefreshProfileResponse } from "@/lib/api-types";
import { ACTIVITY_LABELS, formatNumber, timeAgo } from "@/lib/format";
import { firstIssue, githubUsername } from "@/lib/validation";
import { ActivityTimeline } from "./activity-timeline";
import { BarList } from "./bar-list";
import { SummaryPanel } from "./summary-panel";
import { notifyUsageChanged, UsageMeter } from "@/components/usage-meter";
import { WeeklyChart } from "./weekly-chart";

// The main dashboard: search box + tracked profiles on the left, the selected
// profile's activity on the right. Data comes from our own API routes.

export function Dashboard({ initialLogin }: { initialLogin: string | null }) {
  const router = useRouter();
  const [profiles, setProfiles] = useState<ProfileSummary[] | null>(null);
  const [selected, setSelected] = useState<string | null>(initialLogin);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loadingData, setLoadingData] = useState(false);
  const [busyLogin, setBusyLogin] = useState<string | null>(null); // profile being fetched from GitHub
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadProfiles = useCallback(async () => {
    const res = await apiFetch<{ profiles: ProfileSummary[] }>("/api/profiles");
    setProfiles(res.profiles);
    return res.profiles;
  }, []);

  const loadDashboard = useCallback(async (login: string) => {
    setLoadingData(true);
    setError(null);
    try {
      setData(await apiFetch<DashboardData>(`/api/profiles/${encodeURIComponent(login)}`));
    } catch (err) {
      setData(null);
      setError(errorMessage(err));
    } finally {
      setLoadingData(false);
    }
  }, []);

  const select = useCallback(
    (login: string) => {
      setSelected(login);
      router.replace(`/?u=${encodeURIComponent(login)}`, { scroll: false });
      void loadDashboard(login);
    },
    [router, loadDashboard],
  );

  // First load: the tracked list, then the profile from the URL or the most recent one.
  // State is only set inside the fetch callbacks, and ignored if the component unmounted.
  useEffect(() => {
    let cancelled = false;
    apiFetch<{ profiles: ProfileSummary[] }>("/api/profiles")
      .then((res) => {
        if (cancelled) return;
        setProfiles(res.profiles);
        const first = initialLogin ?? res.profiles[0]?.login ?? null;
        if (first) {
          setSelected(first);
          void loadDashboard(first);
        }
      })
      .catch((err) => {
        if (!cancelled) setError(errorMessage(err));
      });
    return () => {
      cancelled = true;
    };
  }, [initialLogin, loadDashboard]);

  /** Fetches fresh activity from GitHub (adds the profile if new), then shows it. */
  async function track(username: string) {
    setBusyLogin(username.toLowerCase());
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<RefreshProfileResponse>("/api/profiles", {
        method: "POST",
        body: JSON.stringify({ username }),
      });
      setNotice(
        res.created
          ? `Now tracking ${res.profile.login}: ${res.inserted} events stored.`
          : `Refreshed ${res.profile.login}: ${res.inserted} new event${res.inserted === 1 ? "" : "s"}.`,
      );
      await loadProfiles();
      notifyUsageChanged();
      select(res.profile.login);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusyLogin(null);
    }
  }

  async function remove(login: string) {
    if (!window.confirm(`Stop tracking ${login}? Its stored activity will be deleted.`)) return;
    setError(null);
    try {
      await apiFetch(`/api/profiles/${encodeURIComponent(login)}`, { method: "DELETE" });
      const list = await loadProfiles();
      notifyUsageChanged();
      if (selected?.toLowerCase() === login.toLowerCase()) {
        setData(null);
        setSelected(null);
        if (list[0]) select(list[0].login);
        else router.replace("/", { scroll: false });
      }
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="mx-auto grid w-full max-w-6xl flex-1 gap-6 px-4 py-6 lg:grid-cols-[280px_1fr]">
      <aside className="space-y-4">
        <SearchForm busy={busyLogin !== null} onSubmit={track} />
        <ProfileList
          profiles={profiles}
          selected={selected}
          busyLogin={busyLogin}
          onSelect={select}
          onRefresh={track}
          onRemove={remove}
        />
        <UsageMeter />
      </aside>

      <section className="min-w-0 space-y-4">
        {error && <Banner kind="error" onClose={() => setError(null)}>{error}</Banner>}
        {notice && <Banner kind="info" onClose={() => setNotice(null)}>{notice}</Banner>}

        {loadingData && <DashboardSkeleton />}
        {!loadingData && data && <ProfileView data={data} />}
        {!loadingData && !data && profiles?.length === 0 && <EmptyState />}
      </section>
    </div>
  );
}

// ---------------------------------------------------------------- pieces

function SearchForm({ busy, onSubmit }: { busy: boolean; onSubmit: (username: string) => void }) {
  const [value, setValue] = useState("");
  const [hint, setHint] = useState<string | null>(null);

  return (
    <form
      className="space-y-2"
      onSubmit={(e) => {
        e.preventDefault();
        const parsed = githubUsername.safeParse(value);
        if (!parsed.success) {
          setHint(firstIssue(parsed.error));
          return;
        }
        setHint(null);
        onSubmit(parsed.data);
        setValue("");
      }}
    >
      <label htmlFor="username" className="text-sm font-medium">Track a GitHub user</label>
      <div className="flex gap-2">
        <input
          id="username"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="e.g. torvalds"
          autoComplete="off"
          spellCheck={false}
          maxLength={39}
          aria-invalid={hint !== null}
          aria-describedby={hint ? "username-hint" : undefined}
          className="min-w-0 flex-1 rounded-md border border-zinc-300 bg-white px-3 py-2 text-sm outline-none focus:border-zinc-500 dark:border-zinc-700 dark:bg-zinc-900"
        />
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-zinc-900 px-3 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-50 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {busy ? "Fetching…" : "Track"}
        </button>
      </div>
      {hint && <p id="username-hint" className="text-xs text-red-700 dark:text-red-400">{hint}</p>}
    </form>
  );
}

function ProfileList(props: {
  profiles: ProfileSummary[] | null;
  selected: string | null;
  busyLogin: string | null;
  onSelect: (login: string) => void;
  onRefresh: (login: string) => void;
  onRemove: (login: string) => void;
}) {
  const { profiles, selected, busyLogin } = props;
  if (profiles === null) return <div className="h-24 animate-pulse rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />;
  if (profiles.length === 0) return null;

  return (
    <div>
      <h2 className="mb-2 text-xs font-medium uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
        Tracked ({profiles.length})
      </h2>
      <ul className="space-y-1">
        {profiles.map((p) => {
          const isSelected = selected?.toLowerCase() === p.login.toLowerCase();
          const isBusy = busyLogin === p.login.toLowerCase();
          return (
            <li key={p.id} className={`group flex items-center gap-2 rounded-md px-2 py-1.5 ${isSelected ? "bg-zinc-200/70 dark:bg-zinc-800" : "hover:bg-zinc-100 dark:hover:bg-zinc-900"}`}>
              <button type="button" onClick={() => props.onSelect(p.login)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
                {p.avatarUrl && (
                  // eslint-disable-next-line @next/next/no-img-element -- small avatar
                  <img src={p.avatarUrl} alt="" width={24} height={24} className="rounded-full" />
                )}
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium">{p.login}</span>
                  <span className="block text-xs text-zinc-500 dark:text-zinc-400">
                    {p.lastFetchedAt ? `updated ${timeAgo(p.lastFetchedAt)}` : "not fetched"}
                  </span>
                </span>
              </button>
              <button type="button" title={`Refresh ${p.login} from GitHub`} disabled={busyLogin !== null} onClick={() => props.onRefresh(p.login)} className="rounded px-1.5 text-sm text-zinc-500 hover:text-zinc-900 disabled:opacity-40 dark:hover:text-zinc-100">
                <span aria-hidden="true">{isBusy ? "…" : "↻"}</span>
                <span className="sr-only">Refresh</span>
              </button>
              <button type="button" title={`Stop tracking ${p.login}`} onClick={() => props.onRemove(p.login)} className="rounded px-1.5 text-sm text-zinc-500 hover:text-red-700 dark:hover:text-red-400">
                <span aria-hidden="true">×</span>
                <span className="sr-only">Remove</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Card({ title, children, className = "" }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={`min-w-0 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900 ${className}`}>
      <h2 className="mb-3 text-sm font-medium">{title}</h2>
      {children}
    </div>
  );
}

function ProfileView({ data }: { data: DashboardData }) {
  const { profile, stats, events } = data;
  const languages = Object.entries(profile.languages)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, value]) => ({ label, value }));
  const topTypes = Object.entries(stats.byType).sort((a, b) => b[1] - a[1]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-lg border border-zinc-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        {profile.avatarUrl && (
          // eslint-disable-next-line @next/next/no-img-element -- avatar from GitHub
          <img src={profile.avatarUrl} alt="" width={56} height={56} className="rounded-full" />
        )}
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold">
            {profile.name ?? profile.login}{" "}
            <a href={profile.htmlUrl ?? `https://github.com/${profile.login}`} target="_blank" rel="noopener noreferrer" className="text-base font-normal text-zinc-500 hover:underline dark:text-zinc-400">
              @{profile.login}
            </a>
          </h1>
          {profile.bio && <p className="text-sm text-zinc-600 dark:text-zinc-400">{profile.bio}</p>}
        </div>
        <dl className="flex gap-6 text-sm">
          <Stat label="Events stored" value={formatNumber(stats.total)} />
          <Stat label="Public repos" value={formatNumber(profile.publicRepos)} />
          <Stat label="Followers" value={formatNumber(profile.followers)} />
        </dl>
      </div>

      {topTypes.length > 0 && (
        <ul className="flex flex-wrap gap-2" aria-label="Events by type">
          {topTypes.map(([type, count]) => (
            <li key={type} className="rounded-full border border-zinc-200 bg-white px-3 py-1 text-xs dark:border-zinc-800 dark:bg-zinc-900">
              {ACTIVITY_LABELS[type] ?? type} <span className="tabular-nums text-zinc-500 dark:text-zinc-400">{count}</span>
            </li>
          ))}
        </ul>
      )}

      <SummaryPanel key={profile.login} login={profile.login} />

      <div className="grid gap-4 md:grid-cols-3">
        <Card title="Weekly activity (last 12 weeks)" className="md:col-span-3">
          <WeeklyChart weeks={stats.weekly} />
        </Card>
        <Card title="Top repositories" className="md:col-span-2">
          <BarList
            unit="events"
            empty="No repository activity yet."
            items={stats.topRepos.map((r) => ({ label: r.repo, value: r.count, href: `https://github.com/${r.repo}` }))}
          />
        </Card>
        <Card title="Languages (own repos)">
          <BarList unit="repos" empty="No language data." items={languages} />
        </Card>
      </div>

      <Card title={`Recent activity (latest ${events.length})`}>
        <ActivityTimeline events={events} />
      </Card>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

function Banner({ kind, children, onClose }: { kind: "error" | "info"; children: React.ReactNode; onClose: () => void }) {
  const styles =
    kind === "error"
      ? "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200"
      : "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200";
  return (
    <div role={kind === "error" ? "alert" : "status"} className={`flex items-start justify-between gap-4 rounded-md border px-4 py-3 text-sm ${styles}`}>
      <span>{children}</span>
      <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="Dismiss">×</button>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-24 animate-pulse rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />
      <div className="h-56 animate-pulse rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />
      <div className="grid gap-4 md:grid-cols-3">
        <div className="h-40 animate-pulse rounded-lg bg-zinc-200/60 md:col-span-2 dark:bg-zinc-800/60" />
        <div className="h-40 animate-pulse rounded-lg bg-zinc-200/60 dark:bg-zinc-800/60" />
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
      <h2 className="text-lg font-semibold">Track your first developer</h2>
      <p className="mt-1 text-sm text-zinc-600 dark:text-zinc-400">
        Enter a GitHub username on the left to see their recent pushes, pull requests, issues and comments.
      </p>
    </div>
  );
}
