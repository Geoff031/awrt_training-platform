"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Logo from "@/components/Logo";
import { autoSync, announceRefresh } from "@/lib/garmin-sync";

// Wraps a page: sends signed-out visitors to /login and shows the top bar.
export default function Guard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [ready, setReady] = useState(false);
  const [coach, setCoach] = useState(false);
  const [pull, setPull] = useState(0); // how far the page has been pulled down
  const [refreshing, setRefreshing] = useState(false);
  const [toast, setToast] = useState("");

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      if (!data.session) router.replace("/login");
      else {
        setReady(true);
        // Approved coaches get a link to the plan builder
        supabase
          .from("coach_profiles")
          .select("approved")
          .eq("user_id", data.session.user.id)
          .maybeSingle()
          .then(({ data: c }) => setCoach(Boolean(c?.approved)));
      }
    });
  }, [router]);

  // Pull Garmin runs, then tell the page to reload its data
  const refresh = useCallback(async (force: boolean) => {
    setRefreshing(true);
    const r = await autoSync(force);
    if (r.linked || force) announceRefresh();
    setRefreshing(false);
    const msg = r.error
      ? "Garmin sync failed. Try again in a moment."
      : r.saved > 0
        ? `${r.saved} new run${r.saved === 1 ? "" : "s"} from Garmin`
        : force && r.linked
          ? "Up to date"
          : "";
    if (msg) {
      setToast(msg);
      setTimeout(() => setToast(""), 3500);
    }
  }, []);

  // Sync quietly whenever a page opens
  useEffect(() => {
    if (ready) refresh(false);
  }, [ready, refresh]);

  // Pull down from the top of the page to refresh (phones)
  useEffect(() => {
    if (!ready) return;
    let startY: number | null = null;
    let dist = 0;
    const onStart = (e: TouchEvent) => {
      startY = window.scrollY <= 0 ? e.touches[0].clientY : null;
      dist = 0;
    };
    const onMove = (e: TouchEvent) => {
      if (startY === null) return;
      const d = (e.touches[0].clientY - startY) * 0.5;
      if (d <= 0) {
        startY = null;
        setPull(0);
        return;
      }
      dist = Math.min(d, 90);
      setPull(dist);
    };
    const onEnd = () => {
      if (startY !== null && dist >= 60) refresh(true);
      startY = null;
      dist = 0;
      setPull(0);
    };
    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: true });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, [ready, refresh]);

  if (!ready) return <p className="p-6 muted">Loading…</p>;

  const tabs = [
    { href: "/my-plan", text: "My plan" },
    { href: "/", text: "Plans" },
    { href: "/history", text: "History" },
    ...(coach ? [{ href: "/coach/new", text: "Build" }, { href: "/coach/messages", text: "Messages" }] : []),
    { href: "/profile", text: "Profile" },
  ];
  const on = (h: string) => (h === "/" ? path === "/" : path.startsWith(h));
  const signOut = async () => {
    await supabase.auth.signOut();
    router.replace("/login");
  };

  return (
    <div className="mx-auto max-w-2xl p-3 pb-24 sm:p-4">
      {(pull > 0 || refreshing) && (
        <div
          className="pointer-events-none fixed left-0 right-0 z-40 flex justify-center"
          style={{ top: "calc(env(safe-area-inset-top) + 0.5rem)", transform: `translateY(${refreshing ? 8 : pull * 0.6}px)` }}
        >
          <span className="panel rounded-full border line px-4 py-1.5 text-xs shadow">
            {refreshing ? "Refreshing…" : pull >= 60 ? "Release to refresh" : "Pull to refresh"}
          </span>
        </div>
      )}
      {toast && (
        <div className="fixed left-0 right-0 z-40 flex justify-center" style={{ bottom: "calc(env(safe-area-inset-bottom) + 4.5rem)" }}>
          <span className="rounded-full bg-[var(--foreground)] px-4 py-2 text-sm text-[var(--background)] shadow">{toast}</span>
        </div>
      )}
      {/* Desktop and tablet: top bar with every link */}
      <nav className="mb-6 hidden items-center justify-between gap-x-4 border-b line pb-3 text-sm sm:flex">
        <div className="flex items-center gap-x-4 font-medium">
          <Link href="/" aria-label="AWRT home" className="mr-1 flex items-center">
            <Logo height={24} />
          </Link>
          <Link href="/">Plans</Link>
          <Link href="/my-plan">My plan</Link>
          <Link href="/history">History</Link>
          {coach && <Link href="/coach/new">Build plan</Link>}
          {coach && <Link href="/coach/messages">Messages</Link>}
        </div>
        <div className="flex items-center gap-4 muted">
          <Link href="/profile">Profile</Link>
          <button onClick={signOut}>Sign out</button>
        </div>
      </nav>

      {/* Phone: slim top bar, tabs along the bottom like an app */}
      <header className="mb-4 flex items-center justify-between border-b line pb-3 text-sm sm:hidden">
        <Link href="/my-plan" aria-label="AWRT home" className="flex items-center">
          <Logo height={24} />
        </Link>
        <button onClick={signOut} className="muted py-2 pl-4">Sign out</button>
      </header>
      <nav className="tabbar sm:hidden" aria-label="Main">
        {tabs.map((t) => (
          <Link key={t.href} href={t.href} aria-current={on(t.href) ? "page" : undefined} className={on(t.href) ? "tab tab-on" : "tab"}>
            {t.text}
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}
