"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ArrowRight,
  BookOpen,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Dumbbell,
  Flame,
  NotebookPen,
  Play,
  Plus,
  Utensils,
} from "lucide-react";
import { Button, ButtonLink } from "@/components/ui/primitives";
import { localDate, localDateAtNoon, weekDays } from "@/lib/training/date";
import type { Workout } from "@/lib/training/db";
import { foodTotals, sumNutrients } from "@/lib/training/nutrition";
import { firstProgressWeek, summarizeTraining } from "@/lib/training/training-progress";
import { weightLabel, type Exercise } from "@/lib/training/workout";
import { useDatabase, useTraining } from "@/lib/training/workspace";
import { ActiveWorkout, WorkoutSummary } from "./active-workout";
import { ExerciseLibrary } from "./exercise-library";
import { useToday, useTrainingProfile } from "./hooks";
import { gramLabel, kcalLabel } from "./nutrition-controls";
import { QuickLog } from "./quick-log";
import { TrainingSetup } from "./training-preferences";

export function WeeklyActivity({ workouts, days, today }: { workouts: Workout[]; days: number; today?: Date }) {
  const week = today ? weekDays(today) : [];
  const first = week.length ? localDate(week[0]) : "";
  const last = week.length ? localDate(week[6]) : "";
  const trained = new Set(workouts.filter((workout) => workout.localDate >= first && workout.localDate <= last).map((workout) => workout.localDate));
  const todayKey = today ? localDate(today) : "";
  const goalProgress = Math.min(trained.size, days);

  return (
    <section className="card weekly-card" aria-label="This week">
      <div className="row between">
        <h3>This week</h3>
        <span className="pill">{trained.size} / {days} days</span>
      </div>
      <ul className="week-days">
        {week.map((date) => {
          const dateKey = localDate(date);
          const done = trained.has(dateKey);
          const current = dateKey === todayKey;
          return (
            <li key={dateKey} className={`week-day${done ? " day-done" : ""}`} aria-current={current ? "date" : undefined}>
              <span className="sr-only">
                {date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}
                {done && ", workout logged"}
              </span>
              <small aria-hidden="true">{date.toLocaleDateString("en", { weekday: "short" })}</small>
              <span className="week-date" aria-hidden="true">
                {done ? <Check size={17} /> : date.getDate()}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="week-goal">
        <p className="week-count">
          <strong>{trained.size}</strong> / {days} training days
        </p>
        <progress className="week-progress" aria-label="Weekly training goal" value={goalProgress} max={days} />
      </div>
    </section>
  );
}

export function WorkoutList({ workouts }: { workouts: Workout[] }) {
  return (
    <ul className="workout-list">
      {workouts.map((workout) => (
        <li key={workout.id}>
          <Link href={`/app/workouts?id=${workout.id}`}>
            <time className="history-date" dateTime={workout.localDate}>
              {localDateAtNoon(workout.localDate).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
            </time>
            <strong className="history-row-title">{workout.title}</strong>
            <span className="history-duration">
              {Math.max(1, Math.round(((workout.finishedAt ?? workout.startedAt) - workout.startedAt) / 60_000))} min
            </span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function MemberTrainingHub({ memberName }: { memberName: string }) {
  const router = useRouter();
  const { db, notify } = useTraining();
  const { day, today } = useToday();
  const profile = useTrainingProfile();
  const active = useLiveQuery(async () => (await db.getActive()) ?? null, [db]) ?? null;
  const workouts = useLiveQuery(() => db.workouts.orderBy("finishedAt").reverse().toArray(), [db]) ?? [];
  const draft = useLiveQuery(async () => (await db.deviceState.get("quick-log")) ?? null, [db]);
  const todayFoods = useLiveQuery(() => db.foodLogs.where("date").equals(day).toArray(), [db, day], []);
  const goals = useLiveQuery(() => db.nutritionGoals.get("daily"), [db]);
  const progressStart = firstProgressWeek(day, 4);
  const progressHistory = useLiveQuery(
    () =>
      db.transaction("r", [db.workouts, db.sets], async () => {
        const recent = await db.workouts
          .where("localDate")
          .between(progressStart, day, true, true)
          .filter((w) => w.status === "finished")
          .toArray();
        const sets = await db.sets.where("workoutId").anyOf(recent.map((w) => w.id)).toArray();
        return { recent, sets };
      }),
    [db, progressStart, day],
  );

  const [dialog, setDialog] = useState<"quick-log" | "library" | "setup" | null>(null);
  const [error, setError] = useState("");

  const foodTotalsToday = sumNutrients(
    todayFoods.flatMap((entry) => {
      const calc = foodTotals(entry.food, entry.amount, entry.unit);
      return calc ? [calc] : [];
    }),
  );
  const fourWeekStats = summarizeTraining(progressHistory?.recent ?? [], progressHistory?.sets ?? [], day, 4);

  async function startWorkout() {
    setError("");
    try {
      await db.startWorkout();
      router.push("/app/workouts?view=active");
    } catch {
      setError("Could not start a workout. Check that the browser can save data.");
    }
  }

  function quickSaved(message: string) {
    setDialog(null);
    notify(message);
    router.push("/app/workouts?view=active");
  }

  return (
    <section className="stack training-hub" aria-label="Member training dashboard">
      <div className="row between training-header-row">
        <div>
          <p className="eyebrow">
            {today ? today.toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" }) : "Today"}
            <span>· {profile.goal}</span>
          </p>
          <h1>Welcome, {memberName.split(" ")[0]}</h1>
        </div>
        <div className="form-actions">
          <Button type="button" variant="ghost" onClick={() => setDialog("library")}>
            <BookOpen size={17} /> Exercises
          </Button>
          <ButtonLink variant="ghost" href="/app/my-plan">
            My plan
          </ButtonLink>
        </div>
      </div>

      {error && (
        <p role="alert" className="toast toast--error">
          {error}
        </p>
      )}

      <div className="dashboard-grid today-grid">
        <section className="card session-launch" aria-labelledby="session-launch-title">
          <div className="session-launch-main">
            <div>
              {active && (
                <div className="training-status">
                  <span /> In progress
                </div>
              )}
              <h2 id="session-launch-title">{active?.title ?? "Start Workout"}</h2>
              {!active && <p className="muted">Add exercises from 360+ form guides and log sets with a rest timer.</p>}
            </div>
            <Button type="button" onClick={startWorkout}>
              {active ? <Play size={17} /> : <Plus size={20} />} {active ? "Resume workout" : "Start workout"}
            </Button>
          </div>
          <button type="button" className="quick-entry" onClick={() => setDialog("quick-log")}>
            <NotebookPen size={19} aria-hidden="true" />
            <span>
              <strong>Open Quick Log</strong>
              <small>Paste or dictate a workout from your notes</small>
            </span>
            <ArrowRight size={18} aria-hidden="true" />
          </button>
        </section>

        <WeeklyActivity workouts={workouts} days={profile.days} today={today} />
      </div>

      <div className="dashboard-grid">
        <section className="card stack">
          <div className="row between">
            <div className="row">
              <span className="glyph-box">
                <Utensils size={18} />
              </span>
              <h3>Today&apos;s Nutrition</h3>
            </div>
            <Link className="text-link" href="/app/nutrition">
              Open diary <ArrowRight size={15} />
            </Link>
          </div>
          <div className="hub-metric-row">
            <div>
              <strong className="hub-big">{kcalLabel(foodTotalsToday.kcal)}</strong>
              <small className="muted">
                {goals ? `/ ${kcalLabel(goals.kcal)} kcal target` : "kcal logged today"}
              </small>
            </div>
            <div className="hub-macros">
              <span>P {gramLabel(foodTotalsToday.protein)} g</span>
              <span>C {gramLabel(foodTotalsToday.carbs)} g</span>
              <span>F {gramLabel(foodTotalsToday.fat)} g</span>
            </div>
          </div>
          {goals && (
            <progress
              className="calorie-progress"
              aria-label="Daily calorie target"
              value={Math.min(foodTotalsToday.kcal, goals.kcal)}
              max={goals.kcal}
            />
          )}
          <div className="form-actions">
            <ButtonLink variant="ghost" href="/app/nutrition">
              <Plus size={16} /> Log food &amp; meal planner
            </ButtonLink>
          </div>
        </section>

        <section className="card stack">
          <div className="row between">
            <div className="row">
              <span className="glyph-box">
                <ChartNoAxesCombined size={18} />
              </span>
              <h3>4-Week Progress</h3>
            </div>
            <Link className="text-link" href="/app/progress">
              Full progress <ArrowRight size={15} />
            </Link>
          </div>
          <div className="hub-metric-row">
            <div>
              <strong className="hub-big">{fourWeekStats.workouts.length}</strong>
              <small className="muted">sessions · {fourWeekStats.setCount} sets</small>
            </div>
            <div className="hub-macros">
              <span>
                <Flame size={14} aria-hidden="true" /> {weightLabel(fourWeekStats.volume, profile.unit, 0)} {profile.unit} moved
              </span>
            </div>
          </div>
          <div className="form-actions">
            <ButtonLink variant="ghost" href="/app/progress">
              View trends &amp; PRs <ArrowRight size={16} />
            </ButtonLink>
          </div>
        </section>
      </div>

      <section className="card stack">
        <div className="row between">
          <h3>Recent workouts</h3>
          <Link className="text-link" href="/app/workouts">
            View history <ArrowRight size={16} />
          </Link>
        </div>
        {workouts.length ? <WorkoutList workouts={workouts.slice(0, 3)} /> : <p className="muted">No finished workouts yet.</p>}
      </section>

      {!profile.onboarded && (
        <section className="card row between setup-card">
          <div>
            <h3>Training preferences</h3>
            <p className="muted">Set your weekly goal ({profile.days} days) and choose kg or lb.</p>
          </div>
          <Button type="button" variant="ghost" onClick={() => setDialog("setup")}>
            Set up training
          </Button>
        </section>
      )}

      {dialog === "library" && <ExerciseLibrary open onOpenChange={(open) => !open && setDialog(null)} />}
      {dialog === "quick-log" && draft !== undefined && (
        <QuickLog
          unit={profile.unit}
          initialDraft={draft?.id === "quick-log" ? draft.draft : ""}
          onClose={() => setDialog(null)}
          onSaved={quickSaved}
        />
      )}
      {dialog === "setup" && <TrainingSetup open profile={profile} onOpenChange={(open) => !open && setDialog(null)} notify={notify} />}
    </section>
  );
}

export function WorkoutsHub() {
  const router = useRouter();
  const params = useSearchParams();
  const { db, notify } = useTraining();
  const profile = useTrainingProfile();
  const active = useLiveQuery(async () => (await db.getActive()) ?? null, [db]) ?? null;
  const workouts = useLiveQuery(() => db.workouts.orderBy("finishedAt").reverse().toArray(), [db]) ?? [];
  const draft = useLiveQuery(async () => (await db.deviceState.get("quick-log")) ?? null, [db]);
  const [dialog, setDialog] = useState<"quick-log" | "browse-exercises" | "add-exercise" | null>(null);
  const [error, setError] = useState("");

  const view = params.get("view");
  const historyId = params.get("id");
  const quickParam = params.get("quick");
  const libraryParam = params.get("library");

  const openDialog = dialog ?? (quickParam === "1" ? "quick-log" : libraryParam === "1" ? "browse-exercises" : null);

  async function start() {
    setError("");
    try {
      await db.startWorkout();
      router.push("/app/workouts?view=active");
    } catch {
      setError("Could not start a workout. Check that the browser can save data.");
    }
  }

  async function addExercise(exercise: Exercise) {
    if (!active) throw new Error("Start a workout to add an exercise.");
    await db.addExercise(active.id, exercise);
    notify(`${exercise.name} added.`);
  }

  function closeDialog() {
    setDialog(null);
    if (quickParam || libraryParam) router.replace("/app/workouts");
  }

  function quickSaved(message: string) {
    setDialog(null);
    notify(message);
    router.push("/app/workouts?view=active");
  }

  return (
    <div className="stack">
      {error && (
        <p role="alert" className="toast toast--error">
          {error}
        </p>
      )}
      {view === "active" ? (
        <ActiveWorkout
          workout={active}
          unit={profile.unit}
          onAdd={() => setDialog("add-exercise")}
          onStart={start}
          onQuick={() => setDialog("quick-log")}
          onFinished={(id) => router.push(`/app/workouts?id=${id}`)}
          notify={notify}
        />
      ) : historyId ? (
        <WorkoutSummary key={historyId} id={historyId} unit={profile.unit} notify={notify} />
      ) : (
        <div className="stack">
          <div className="row between training-header-row">
            <div>
              <p className="eyebrow">Training journal</p>
              <h1>Workouts</h1>
            </div>
            <div className="form-actions">
              <Button type="button" variant="ghost" onClick={() => setDialog("quick-log")}>
                <NotebookPen size={18} /> Quick Log
              </Button>
              <Button type="button" onClick={start}>
                <Plus size={19} /> {active ? "Resume workout" : "Start workout"}
              </Button>
            </div>
          </div>

          <section className="card row between setup-card">
            <div className="row">
              <span className="glyph-box">
                <BookOpen size={21} />
              </span>
              <div>
                <h3>Exercise library</h3>
                <p className="muted">Browse 360+ form guides, movement images, and demo videos by muscle group.</p>
              </div>
            </div>
            <Button type="button" variant="ghost" onClick={() => setDialog("browse-exercises")}>
              Browse exercises
            </Button>
          </section>

          <section className="card stack">
            <h2>Workout history</h2>
            {workouts.length ? (
              <WorkoutList workouts={workouts} />
            ) : (
              <div className="empty-state stack">
                <span className="glyph-box">
                  <Dumbbell size={23} />
                </span>
                <h3>No finished workouts</h3>
                <p className="muted">Finish a session to build your training history.</p>
              </div>
            )}
          </section>
        </div>
      )}

      {(openDialog === "browse-exercises" || openDialog === "add-exercise") && (
        <ExerciseLibrary
          open
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
          onPick={openDialog === "add-exercise" ? addExercise : undefined}
        />
      )}
      {openDialog === "quick-log" && draft !== undefined && (
        <QuickLog
          unit={profile.unit}
          initialDraft={draft?.id === "quick-log" ? draft.draft : ""}
          onClose={closeDialog}
          onSaved={quickSaved}
        />
      )}
    </div>
  );
}
