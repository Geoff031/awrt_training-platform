import { supabase } from "@/lib/supabase";
import type { GarminRun } from "@/lib/garmin-parse";
import { matchRuns, PlannedRun } from "@/lib/garmin-match";
import { Workout, toISODate, workoutDate } from "@/lib/pace";

// Quiet background sync of the last few weeks of Garmin runs.
// Saves them to the history and fills matching plan days (same date, not yet logged) as done.
// Does nothing for accounts that are not linked to Garmin.

export type SyncResult = { linked: boolean; saved: number; imported: number; error?: string };

const RECENT_DAYS = 21;
const MIN_GAP_MS = 90_000; // do not ask Garmin more than once every 90 seconds, unless forced
let lastRun = 0;
let inFlight: Promise<SyncResult> | null = null;

async function doSync(): Promise<SyncResult> {
  const { data: auth } = await supabase.auth.getSession();
  const session = auth.session;
  if (!session) return { linked: false, saved: 0, imported: 0 };
  const headers = { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" };

  const status = await fetch("/api/garmin/status", { headers }).then((r) => r.json()).catch(() => ({ linked: false }));
  if (!status.linked) return { linked: false, saved: 0, imported: 0 };

  const today = toISODate(new Date());
  const floor = new Date();
  floor.setDate(floor.getDate() - RECENT_DAYS);
  const from = toISODate(floor);

  const runs: GarminRun[] = [];
  for (let page = 0; page < 5; page++) {
    const res = await fetch("/api/garmin/runs", { method: "POST", headers, body: JSON.stringify({ from, to: today, page }) });
    const json = await res.json();
    if (!json.ok) return { linked: true, saved: 0, imported: 0, error: json.message ?? "Garmin did not return your runs." };
    runs.push(...(json.runs as GarminRun[]));
    if (!json.more) break;
  }
  if (runs.length === 0) return { linked: true, saved: 0, imported: 0 };

  // How many are new?
  const { data: existing } = await supabase.from("activities").select("external_id").eq("source", "garmin").gte("activity_date", from);
  const known = new Set((existing ?? []).map((r) => r.external_id as string));
  const fresh = runs.filter((r) => !known.has(r.id)).length;

  const { error } = await supabase.from("activities").upsert(
    runs.map((r) => ({
      user_id: session.user.id,
      source: "garmin",
      external_id: r.id,
      activity_date: r.date,
      started_local: r.started,
      name: r.name || null,
      activity_type: r.type,
      event_type: r.event,
      distance_km: r.distance_km,
      duration_seconds: r.time_seconds,
      elevation_gain_m: r.elevation,
      avg_hr: r.avg_hr,
      max_hr: r.max_hr,
      hr_zone_seconds: r.zones,
      best_splits: r.splits,
    })),
    { onConflict: "user_id,source,external_id" },
  );
  if (error) return { linked: true, saved: 0, imported: 0, error: error.message };

  // Fill plan days that have a run on the same date and are not logged yet
  let imported = 0;
  const { data: plans } = await supabase
    .from("user_plans")
    .select("id,start_date,plans(plan_workouts(*))")
    .eq("status", "active");
  const rows = (plans as unknown as { id: string; start_date: string; plans: { plan_workouts: Workout[] } }[]) ?? [];
  if (rows.length > 0) {
    const { data: logs } = await supabase.from("workout_logs").select("user_plan_id,workout_id").in("user_plan_id", rows.map((r) => r.id));
    const logged = new Set((logs ?? []).map((l) => `${l.user_plan_id}:${l.workout_id}`));
    const taken = new Set<string>();
    const inserts: Record<string, unknown>[] = [];
    for (const p of rows) {
      const planned: PlannedRun[] = p.plans.plan_workouts.map((w) => ({
        workout_id: w.id,
        date: toISODate(workoutDate(p.start_date, w.week_number, w.day_number)),
        distance_km: w.distance_km === null ? null : Number(w.distance_km),
        isRest: w.type === "rest",
      }));
      const done = new Set(planned.filter((x) => logged.has(`${p.id}:${x.workout_id}`)).map((x) => x.workout_id));
      const summaries = runs
        .filter((r) => !taken.has(r.id))
        .map((r) => ({ id: r.id, date: r.date, distance_km: r.distance_km, time_seconds: r.time_seconds }));
      for (const m of matchRuns(summaries, planned, done, today)) {
        taken.add(m.run.id);
        inserts.push({
          user_plan_id: p.id,
          workout_id: m.workout_id,
          status: "done",
          actual_distance_km: Math.round(m.run.distance_km * 10) / 10,
          actual_time_seconds: m.run.time_seconds,
          source: "garmin",
        });
      }
    }
    if (inserts.length > 0) {
      const { error: e2 } = await supabase.from("workout_logs").upsert(inserts, { onConflict: "user_plan_id,workout_id" });
      if (!e2) imported = inserts.length;
    }
  }
  return { linked: true, saved: fresh, imported };
}

// Runs the sync (or joins one already running) and tells open pages to reload when something changed.
export async function autoSync(force = false): Promise<SyncResult> {
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastRun < MIN_GAP_MS) return { linked: false, saved: 0, imported: 0 };
  inFlight = doSync()
    .catch((): SyncResult => ({ linked: false, saved: 0, imported: 0, error: "Could not reach the server." }))
    .finally(() => {
      lastRun = Date.now();
      inFlight = null;
    });
  const r = await inFlight;
  return r;
}

export const REFRESH_EVENT = "awrt:refresh";
export const announceRefresh = () => window.dispatchEvent(new Event(REFRESH_EVENT));
