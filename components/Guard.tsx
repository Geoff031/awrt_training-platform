"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import { supabase } from "@/lib/supabase";
import Logo from "@/components/Logo";

// Wraps a page: sends signed-out visitors to /login and shows the top bar.
export default function Guard({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const [ready, setReady] = useState(false);
  const [coach, setCoach] = useState(false);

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
    <div className="mx-auto max-w-2xl p-4 pb-24 sm:pb-4">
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
