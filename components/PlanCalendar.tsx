"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import WorkoutDetail from "@/components/WorkoutDetail";
import RunCard from "@/components/RunCard";
import type { Activity } from "@/lib/activities";
import { Paces, Workout, formatDate, formatDuration, formatPace, toISODate, workoutDate } from "@/lib/pace";

export type LogStatus = "done" | "skipped";
export type LogEntry = { status: LogStatus; distance_km: number | null; time_seconds: number | null; source: string };
export type LogInput = { status: LogStatus; distance_km: number | null; time_seconds: number | null };
type Status = LogStatus | "missed" | "today" | "upcoming" | "rest";

type Props = {
  startDate: string;
  workouts: Workout[];
  paces: Paces | null;
  goalSeconds: number | null;
  logs: Record<string, LogEntry>; // workout id -> log
  onLog: (workoutId: string, entry: LogInput | null) => Promise<string | null>; // returns an error message, or null
  extra?: (w: Workout) => React.ReactNode; // optional content under the selected day (e.g. comments)
  runs?: Activity[]; // the runner's saved run history (shown on every day, plan or not)
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const GLYPH: Partial<Record<Status, string>> = { done: "✓", missed: "✕", skipped: "–" };
const CELL_CLASS: Partial<Record<Status, string>> = { done: "cal-done", missed: "cal-missed", skipped: "cal-skipped" };

const SHORT: Record<string, string> = {
  easy: "Easy", long: "Long", tempo: "Tempo", hills: "Hills", intervals: "Intvl",
  progression: "Prog", recovery: "Recov", fartlek: "Fart", race: "Race",
};

// Explains the symbols on the calendar (opened from the i button)
function Key({ hasPlan, onClose }: { hasPlan: boolean; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const Row = ({ chip, text }: { chip: React.ReactNode; text: string }) => (
    <li className="flex items-center gap-3">
      <span className="flex w-10 shrink-0 justify-center">{chip}</span>
      <span>{text}</span>
    </li>
  );
  const box = "flex h-8 w-9 items-start justify-between rounded-md border line px-1 py-0.5 text-[10px] leading-none";
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/50 p-4 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Calendar key"
        className="w-full max-w-sm rounded-lg border line bg-[var(--background)] p-5 shadow-xl"
        style={{ marginBottom: "env(safe-area-inset-bottom)" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-semibold">Calendar key</h3>
          <button className="btn-ghost" onClick={onClose} aria-label="Close">
            Close
          </button>
        </div>
        <ul className="space-y-3 text-sm">
          {hasPlan && <Row chip={<span className={`${box} cal-plan`}>12</span>} text="Shaded: a day in your plan" />}
          {hasPlan && <Row chip={<span className={`${box} cal-done`}>12<span>✓</span></span>} text="Done" />}
          {hasPlan && <Row chip={<span className={`${box} cal-missed`}>12<span>✕</span></span>} text="Missed" />}
          {hasPlan && <Row chip={<span className={`${box} cal-skipped`}>12<span>–</span></span>} text="Skipped" />}
          {hasPlan && <Row chip={<span className="text-base">★</span>} text="Race day" />}
          <Row chip={<span className="font-semibold">▸</span>} text="A run you did (from your watch)" />
          <Row chip={<span className="cal-today text-xs">27</span>} text="Today" />
          <Row chip={<span className="text-center text-[11px] leading-tight"><b>42</b><br /><span className="muted">/50</span></span>} text="Km column: km run / km planned that week" />
        </ul>
      </div>
    </div>
  );
}

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const fromISO = (iso: string) => new Date(iso + "T00:00:00");

// Distance, optional time, then Mark done or Skip
function LogForm({
  planned,
  isRace,
  busy,
  onSubmit,
}: {
  planned: number | null;
  isRace: boolean;
  busy: boolean;
  onSubmit: (input: LogInput) => void;
}) {
  const [dist, setDist] = useState(planned ? String(planned) : "");
  const [h, setH] = useState("");
  const [m, setM] = useState("");
  const [s, setS] = useState("");
  const [err, setErr] = useState("");

  function submit(status: LogStatus) {
    setErr("");
    if (status === "skipped") return onSubmit({ status, distance_km: null, time_seconds: null });
    const d = dist.trim() === "" ? null : Number(dist);
    if (d !== null && !(d > 0 && d <= 100)) return setErr("Enter the distance in km, for example 5.2.");
    const secs = (Number(h) || 0) * 3600 + (Number(m) || 0) * 60 + (Number(s) || 0);
    if ((h || m || s) && secs <= 0) return setErr("Enter a valid time.");
    onSubmit({
      status,
      distance_km: d === null ? null : Math.round(d * 10) / 10,
      time_seconds: secs > 0 ? secs : null,
    });
  }

  const digits = (v: string) => v.replace(/\D/g, "");
  return (
    <div>
      <p className="mb-2 text-sm font-medium">{isRace ? "Log your race" : "Log this run"}</p>
      <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
        <label className="text-sm">
          <span className="mb-1 block muted">Distance (km)</span>
          <input
            inputMode="decimal"
            className="field w-24 text-center"
            value={dist}
            onChange={(e) => setDist(e.target.value.replace(/[^0-9.]/g, ""))}
          />
        </label>
        <div className="text-sm">
          <span className="mb-1 block muted">{isRace ? "Finish time" : "Time (optional)"}</span>
          <div className="flex items-center gap-1.5">
            <input aria-label="Hours" inputMode="numeric" placeholder="h" className="field w-14 text-center" value={h} onChange={(e) => setH(digits(e.target.value))} />
            <span className="muted">:</span>
            <input aria-label="Minutes" inputMode="numeric" placeholder="mm" className="field w-14 text-center" value={m} onChange={(e) => setM(digits(e.target.value))} />
            <span className="muted">:</span>
            <input aria-label="Seconds" inputMode="numeric" placeholder="ss" className="field w-14 text-center" value={s} onChange={(e) => setS(digits(e.target.value))} />
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-2">
        <button className="btn" disabled={busy} onClick={() => submit("done")}>
          Mark done
        </button>
        <button className="btn-ghost" disabled={busy} onClick={() => submit("skipped")}>
          Skip
        </button>
      </div>
      {err && <p className="mt-2 text-sm">{err}</p>}
    </div>
  );
}

export default function PlanCalendar({ startDate, workouts, paces, goalSeconds, logs, onLog, extra, runs = [] }: Props) {
  const todayISO = toISODate(new Date());

  // Every day of the plan, including rest days: date -> workout
  const byDate = useMemo(() => {
    const m = new Map<string, Workout>();
    for (const w of workouts) m.set(toISODate(workoutDate(startDate, w.week_number, w.day_number)), w);
    return m;
  }, [workouts, startDate]);

  const dates = useMemo(() => Array.from(byDate.keys()).sort(), [byDate]);
  const firstISO = dates[0];
  const lastISO = dates[dates.length - 1];
  const hasPlan = dates.length > 0;

  // Saved runs by day
  const runsByDate = useMemo(() => {
    const m = new Map<string, Activity[]>();
    for (const r of runs) m.set(r.activity_date, [...(m.get(r.activity_date) ?? []), r]);
    return m;
  }, [runs]);
  const kmOn = (iso: string) => (runsByDate.get(iso) ?? []).reduce((sum, r) => sum + r.distance_km, 0);
  const fmtKm = (km: number) => (km >= 100 ? String(Math.round(km)) : String(Number(km.toFixed(1))));

  // Rolling calendar: opens on the current month, and you can go to any month
  const [month, setMonth] = useState(() => monthStart(new Date()));
  const [selected, setSelected] = useState<string | null>(() => (byDate.has(todayISO) || runsByDate.has(todayISO) ? todayISO : null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [showKey, setShowKey] = useState(false);
  const scrollNext = useRef(false);

  // Tapping a day jumps to its details
  const pick = (iso: string) => {
    scrollNext.current = true;
    setSelected(iso);
  };
  useEffect(() => {
    if (!scrollNext.current) return;
    scrollNext.current = false;
    requestAnimationFrame(() => document.getElementById("day-detail")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [selected]);

  function statusOf(w: Workout, iso: string): Status {
    if (w.type === "rest") return "rest";
    const logged = logs[w.id]?.status;
    if (logged) return logged;
    if (iso < todayISO) return "missed";
    return iso === todayISO ? "today" : "upcoming";
  }

  // Totals above the calendar
  const counts = { done: 0, skipped: 0, missed: 0, upcoming: 0 };
  byDate.forEach((w, iso) => {
    const st = statusOf(w, iso);
    if (st === "done") counts.done++;
    else if (st === "skipped") counts.skipped++;
    else if (st === "missed") counts.missed++;
    else if (st !== "rest") counts.upcoming++;
  });

  // Month grid: full Monday-to-Sunday rows, with the plan week number on the left
  const y = month.getFullYear();
  const mo = month.getMonth();
  const offset = (new Date(y, mo, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(y, mo + 1, 0).getDate();
  const rows = Array.from({ length: Math.ceil((offset + daysInMonth) / 7) }, (_, r) =>
    Array.from({ length: 7 }, (_, d) => toISODate(new Date(y, mo, 1 - offset + r * 7 + d)))
  );
  const shiftMonth = (by: number) => setMonth(new Date(y, mo + by, 1));

  const selW = selected ? byDate.get(selected) : undefined;
  const selStatus = selW && selected ? statusOf(selW, selected) : null;
  const entry = selW ? logs[selW.id] : undefined;

  function goToPlan() {
    const target = todayISO < firstISO ? firstISO : lastISO;
    setMonth(monthStart(fromISO(target)));
    setSelected(target);
  }

  async function submit(input: LogInput | null) {
    if (!selW) return;
    setBusy(true);
    setError("");
    const err = await onLog(selW.id, input);
    if (err) setError(err);
    setBusy(false);
  }

  return (
    <div>
      <div className="mb-3 flex items-center justify-between gap-3">
        <p className="text-sm muted">
          {hasPlan ? `${counts.done} done · ${counts.missed} missed · ${counts.skipped} skipped · ${counts.upcoming} to go` : "Your runs"}
        </p>
        <button
          type="button"
          onClick={() => setShowKey(true)}
          aria-label="Calendar key"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current text-sm font-semibold italic leading-none muted"
        >
          i
        </button>
      </div>
      {showKey && <Key hasPlan={hasPlan} onClose={() => setShowKey(false)} />}

      <div className="mb-2 flex items-center justify-between">
        <button className="btn-ghost" aria-label="Previous month" onClick={() => shiftMonth(-1)}>
          ‹
        </button>
        <div className="flex items-center gap-3">
          <h3 className="font-semibold">{month.toLocaleDateString("en-ZA", { month: "long", year: "numeric" })}</h3>
          <button
            className="text-sm underline"
            onClick={() => {
              setMonth(monthStart(new Date()));
              if (byDate.has(todayISO) || runsByDate.has(todayISO)) setSelected(todayISO);
            }}
          >
            Today
          </button>
        </div>
        <button className="btn-ghost" aria-label="Next month" onClick={() => shiftMonth(1)}>
          ›
        </button>
      </div>

      <div className="grid grid-cols-[1.25rem_repeat(7,minmax(0,1fr))_2rem] gap-[3px] sm:grid-cols-[1.75rem_repeat(7,minmax(0,1fr))_2.5rem] sm:gap-1">
        <div className="pb-1 text-center text-xs muted">Wk</div>
        {WEEKDAYS.map((d) => (
          <div key={d} className="pb-1 text-center text-xs muted">
            {d}
          </div>
        ))}
        <div className="pb-1 text-center text-xs muted">Km</div>
        {rows.map((row) => {
          const planWeek = row.map((iso) => byDate.get(iso)).find(Boolean)?.week_number ?? null;
          // Weekly total: km run (saved runs, plus runs logged by hand) against km planned
          const ran = row.reduce((sum, iso) => {
            const w = byDate.get(iso);
            const manual = w && logs[w.id]?.status === "done" && logs[w.id]?.source === "manual" ? Number(logs[w.id].distance_km ?? 0) : 0;
            return sum + kmOn(iso) + manual;
          }, 0);
          const planned = row.reduce((sum, iso) => sum + Number(byDate.get(iso)?.distance_km ?? 0), 0);
          return [
            <div
              key={row[0] + "-wk"}
              className={`flex items-center justify-center text-[11px] ${planWeek ? "cal-weeklabel font-semibold cal-wk" : ""}`}
            >
              {planWeek ? `W${planWeek}` : ""}
            </div>,
            ...row.map((iso) => {
              const date = fromISO(iso);
              const inMonth = date.getMonth() === mo;
              // The 1st of a month also shows the month, e.g. "1 Dec"
              const day = date.getDate() === 1 ? `1 ${date.toLocaleDateString("en-ZA", { month: "short" })}` : date.getDate();
              const w = byDate.get(iso);
              const isToday = iso === todayISO;
              if (!w) {
                const km = kmOn(iso);
                if (km > 0) {
                  return (
                    <button
                      key={iso}
                      type="button"
                      onClick={() => pick(iso)}
                      aria-pressed={iso === selected}
                      aria-label={`${formatDate(date)}: ran ${fmtKm(km)} km`}
                      className={`cal-cell cal-ran ${inMonth ? "" : "cal-other-month"} ${iso === selected ? "cal-selected" : ""}`}
                    >
                      <span className={`whitespace-nowrap text-xs ${isToday ? "cal-today" : ""}`}>{day}</span>
                      <span className="font-medium">{fmtKm(km)}<span className="hidden sm:inline"> km</span></span>
                    </button>
                  );
                }
                return (
                  <div key={iso} className={`cal-cell cal-out ${inMonth ? "" : "cal-other-month"}`}>
                    <span className={`whitespace-nowrap text-xs ${isToday ? "cal-today" : ""}`}>{day}</span>
                  </div>
                );
              }
              const st = statusOf(w, iso);
              const isRest = st === "rest";
              const isRace = w.type === "race";
              const glyph = GLYPH[st] ?? (isRace ? "★" : "");
              return (
                <button
                  key={iso}
                  type="button"
                  onClick={() => pick(iso)}
                  aria-pressed={iso === selected}
                  aria-label={`${formatDate(date)}: ${isRest ? "rest day" : `${isRace ? "race day" : w.type} ${w.distance_km ?? ""} km`}, ${st}`}
                  className={`cal-cell cal-plan ${CELL_CLASS[st] ?? ""} ${iso === selected ? "cal-selected" : ""}`}
                >
                  <span className="flex items-start justify-between">
                    <span className={`whitespace-nowrap text-xs ${isToday ? "cal-today" : ""}`}>{day}</span>
                    <span className="text-xs leading-none">{glyph}</span>
                  </span>
                  {isRest ? (
                    <span className="opacity-60">Rest</span>
                  ) : (
                    <>
                      <span className={isRace ? "font-bold" : "font-medium capitalize"}>
                        <span className="sm:hidden">{SHORT[w.type] ?? w.type}</span>
                        <span className="hidden sm:inline">{isRace ? "Race day" : w.type}</span>
                      </span>
                      <span className="opacity-70">
                        {w.distance_km ? w.distance_km : ""}
                        {w.distance_km ? <span className="hidden sm:inline"> km</span> : null}
                      </span>
                    </>
                  )}
                  {kmOn(iso) > 0 && <span className="font-semibold">▸{fmtKm(kmOn(iso))}<span className="hidden sm:inline"> km</span></span>}
                </button>
              );
            }),
            <div
              key={row[0] + "-km"}
              title={planned > 0 ? `Run ${fmtKm(ran)} km of ${fmtKm(planned)} km planned` : ran > 0 ? `Run ${fmtKm(ran)} km` : undefined}
              className="flex flex-col items-center justify-center text-center text-[11px] leading-tight"
            >
              {ran > 0 || planned > 0 ? <span className="font-semibold">{fmtKm(ran)}</span> : null}
              {planned > 0 ? <span className="muted">/{fmtKm(planned)}</span> : null}
            </div>,
          ];
        })}
      </div>

      <p className="mt-2 text-xs muted">
        Tap a day to see it. Tap <span className="italic">i</span> for the key. Distances are in km.
      </p>

      {!selW && selected && (runsByDate.get(selected)?.length ?? 0) > 0 && (
        <div id="day-detail" className="panel mt-4 scroll-mt-4 space-y-2 rounded border line p-4">
          <h3 className="font-semibold">{formatDate(fromISO(selected), true)}</h3>
          {runsByDate.get(selected)!.map((r) => <RunCard key={r.id} run={r} />)}
        </div>
      )}

      {hasPlan && !selW && (
        <p className="mt-4 text-sm muted">
          {todayISO < firstISO
            ? `Your plan starts ${formatDate(fromISO(firstISO), true)}. `
            : todayISO > lastISO
              ? `Your plan finished ${formatDate(fromISO(lastISO), true)}. `
              : "Select a day to see the workout. "}
          {(todayISO < firstISO || todayISO > lastISO) && (
            <button className="underline" onClick={goToPlan}>
              Go to plan
            </button>
          )}
        </p>
      )}

      {selW && selected && selStatus && (
        <div id="day-detail" className="panel mt-4 scroll-mt-4 rounded border line p-4">
          <div className="mb-1 flex items-baseline justify-between gap-3">
            <h3 className="font-semibold">{formatDate(fromISO(selected), true)}</h3>
            <span className="text-sm muted">
              Week {selW.week_number} ·{" "}
              {selStatus === "done"
                ? "Done"
                : selStatus === "skipped"
                  ? "Skipped"
                  : selStatus === "missed"
                    ? "Missed"
                    : selStatus === "today"
                      ? "Today"
                      : selStatus === "rest"
                        ? "Rest day"
                        : "Upcoming"}
            </span>
          </div>

          {selStatus === "rest" ? (
            <p className="text-sm muted">{selW.description || "Rest day. Recovery is part of the plan."}</p>
          ) : (
            <>
              <p className="mb-4 text-sm muted">
                <span className={selW.type === "race" ? "" : "capitalize"}>{selW.type === "race" ? "Race day" : selW.type}</span> · {selW.distance_km} km
                {selW.description ? ` · ${selW.description}` : ""}
              </p>
              <WorkoutDetail w={selW} paces={paces} />

              <div className="mt-4 border-t line pt-4">
                {entry ? (
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="text-sm">
                      {entry.status === "skipped" ? (
                        <p>Skipped</p>
                      ) : (
                        <>
                          <p>
                            Logged {entry.distance_km ?? selW.distance_km} km
                            {entry.time_seconds ? ` in ${formatDuration(entry.time_seconds)}` : ""}
                            {entry.time_seconds && (entry.distance_km ?? selW.distance_km)
                              ? ` · ${formatPace(entry.time_seconds / Number(entry.distance_km ?? selW.distance_km))} /km`
                              : ""}
                            {entry.source !== "manual" ? ` · via ${entry.source}` : ""}
                          </p>
                          {selW.type === "race" && entry.time_seconds && goalSeconds ? (
                            <p className="muted">
                              {entry.time_seconds <= goalSeconds
                                ? `${formatDuration(goalSeconds - entry.time_seconds)} faster than your ${formatDuration(goalSeconds)} goal`
                                : `${formatDuration(entry.time_seconds - goalSeconds)} slower than your ${formatDuration(goalSeconds)} goal`}
                            </p>
                          ) : null}
                        </>
                      )}
                    </div>
                    <button className="btn-ghost" disabled={busy} onClick={() => submit(null)}>
                      Undo
                    </button>
                  </div>
                ) : selected > todayISO ? (
                  <p className="text-sm muted">You can log this run on the day.</p>
                ) : (
                  <LogForm key={selected} planned={selW.distance_km} isRace={selW.type === "race"} busy={busy} onSubmit={submit} />
                )}
                {error && <p className="mt-2 text-sm">{error}</p>}
              </div>
            </>
          )}
          {(runsByDate.get(selected)?.length ?? 0) > 0 && (
            <div className="mt-4 space-y-2 border-t line pt-3">
              <p className="text-sm font-medium">Your run{runsByDate.get(selected)!.length === 1 ? "" : "s"} this day</p>
              {runsByDate.get(selected)!.map((r) => <RunCard key={r.id} run={r} />)}
            </div>
          )}
          {extra && <div className="mt-4 border-t line pt-3">{extra(selW)}</div>}
        </div>
      )}
    </div>
  );
}
