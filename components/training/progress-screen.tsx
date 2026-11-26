"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { ArrowRight, ChartNoAxesCombined } from "lucide-react";
import { ButtonLink } from "@/components/ui/primitives";
import { localDateAtNoon } from "@/lib/training/date";
import { firstProgressWeek, progressRanges, summarizeTraining, type ProgressRange } from "@/lib/training/training-progress";
import { weightLabel, type Unit } from "@/lib/training/workout";
import { useDatabase } from "@/lib/training/workspace";
import { WeeklyActivity, WorkoutList } from "./dashboard";
import { useToday, useTrainingProfile } from "./hooks";

const numberLabel = new Intl.NumberFormat("en-IN");
const dateLabel = (key: string) => localDateAtNoon(key).toLocaleDateString(undefined, { month: "short", day: "numeric" });

export function ProgressScreen() {
  const db = useDatabase();
  const { day: today } = useToday();
  const profile = useTrainingProfile();
  const [range, setRange] = useState<ProgressRange>(8);
  const historyStart = firstProgressWeek(today, 12);

  const history = useLiveQuery(
    () =>
      db.transaction("r", [db.workouts, db.sets, db.workoutExercises], async () => {
        const workouts = await db.workouts
          .where("localDate")
          .between(historyStart, today, true, true)
          .filter((workout) => workout.status === "finished")
          .reverse()
          .sortBy("finishedAt");
        const ids = workouts.map(({ id }) => id);
        const [sets, exercises] = await Promise.all([
          db.sets.where("workoutId").anyOf(ids).toArray(),
          db.workoutExercises.where("workoutId").anyOf(ids).toArray(),
        ]);
        return { workouts, sets, exerciseNames: new Map(exercises.map(({ id, name }) => [id, name])) };
      }),
    [db, historyStart, today],
  );

  const data = useMemo(
    () => summarizeTraining(history?.workouts ?? [], history?.sets ?? [], today, range),
    [history, today, range],
  );
  const hours = Math.floor(data.minutes / 60);
  const minutes = data.minutes % 60;

  return (
    <div className="stack progress-screen">
      <div className="row between training-header-row">
        <div>
          <p className="eyebrow">Training log</p>
          <h1>Progress</h1>
        </div>
        <div className="segments" role="group" aria-label="Progress date range">
          {progressRanges.map((value) => (
            <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>
              {value} weeks
            </button>
          ))}
        </div>
      </div>

      {history === undefined ? (
        <p className="muted" role="status">
          Loading training history…
        </p>
      ) : (
        <>
          <dl className="progress-metrics" aria-label="Training totals">
            <div>
              <dt>Sessions</dt>
              <dd>{numberLabel.format(data.workouts.length)}</dd>
            </div>
            <div>
              <dt>Sets logged</dt>
              <dd>{numberLabel.format(data.setCount)}</dd>
            </div>
            <div>
              <dt>Training time</dt>
              <dd className="progress-time">
                {hours > 0 && (
                  <span>
                    {hours}
                    <small> h</small>
                  </span>
                )}
                <span>
                  {minutes}
                  <small> m</small>
                </span>
              </dd>
            </div>
            <div>
              <dt>Load moved</dt>
              <dd>
                {weightLabel(data.volume, profile.unit, 0)} <small>{profile.unit}</small>
              </dd>
            </div>
          </dl>

          <div className="progress-overview">
            <TrainingChart weeks={data.weeks} unit={profile.unit} />
            <WeeklyActivity workouts={data.workouts} days={profile.days} today={localDateAtNoon(today)} />
          </div>

          {data.workouts.length ? (
            <div className="progress-details">
              <section className="card recent-card">
                <div className="card-heading">
                  <h2>Training history</h2>
                  <Link className="text-link" href="/app/workouts">
                    All workouts <ArrowRight size={16} />
                  </Link>
                </div>
                <WorkoutList workouts={data.workouts.slice(0, 5)} />
              </section>
              <section className="card recent-card">
                <div className="card-heading">
                  <h2>Heaviest sets by lift</h2>
                </div>
                {data.bestSets.length ? (
                  <ul className="progress-lifts">
                    {data.bestSets.slice(0, 5).map((set) => (
                      <li key={set.id}>
                        <Link href={`/app/workouts?id=${set.workoutId}`}>
                          <span>{history.exerciseNames.get(set.workoutExerciseId) ?? "Exercise"}</span>
                          <strong>
                            {weightLabel(set.loadGrams ?? 0, profile.unit)} {profile.unit} × {set.reps}
                          </strong>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="muted">Weighted sets will appear here.</p>
                )}
              </section>
            </div>
          ) : (
            <section className="card progress-start">
              <ChartNoAxesCombined size={24} aria-hidden="true" />
              <div>
                <h3>{range}-week training history</h3>
                <p className="muted">Finish a workout to see your sessions, sets, and load here.</p>
              </div>
              <ButtonLink variant="ghost" href="/app/workouts?view=active">
                Open workout <ArrowRight size={16} />
              </ButtonLink>
            </section>
          )}
        </>
      )}
    </div>
  );
}

function TrainingChart({ weeks, unit }: { weeks: ReturnType<typeof summarizeTraining>["weeks"]; unit: Unit }) {
  const [metric, setMetric] = useState<"sessions" | "volume">("sessions");
  const [selected, setSelected] = useState("");
  const current = weeks.find(({ start }) => start === selected) ?? weeks[weeks.length - 1];
  const peak = Math.max(1, ...weeks.map((week) => week[metric]));
  const format = (week: typeof current) =>
    metric === "sessions" ? `${week.sessions} ${week.sessions === 1 ? "session" : "sessions"}` : `${weightLabel(week.volume, unit)} ${unit}`;

  return (
    <section className="card training-chart" aria-labelledby="weekly-trend-heading">
      <div className="card-heading">
        <h2 id="weekly-trend-heading">Weekly trend</h2>
        <div className="segments" role="group" aria-label="Weekly trend metric">
          <button type="button" aria-pressed={metric === "sessions"} onClick={() => setMetric("sessions")}>
            Sessions
          </button>
          <button type="button" aria-pressed={metric === "volume"} onClick={() => setMetric("volume")}>
            Load
          </button>
        </div>
      </div>
      <div
        className={`training-bars${weeks.length > 4 ? " training-bars-dense" : ""}`}
        role="group"
        aria-label="Select a week"
        style={{ gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))` }}
      >
        {weeks.map((week) => (
          <button key={week.start} type="button" aria-pressed={current.start === week.start} onClick={() => setSelected(week.start)}>
            <span className="training-bar-track" aria-hidden="true">
              <span style={{ height: `${(100 * week[metric]) / peak}%` }} />
            </span>
            <span className="training-bar-date">{dateLabel(week.start)}</span>
            <span className="sr-only">
              , week starting, {format(week)}
            </span>
          </button>
        ))}
      </div>
      <p className="training-chart-caption" aria-live="polite">
        <span>
          {dateLabel(current.start)} – {dateLabel(current.end)}
        </span>
        <strong>{format(current)}</strong>
      </p>
    </section>
  );
}
