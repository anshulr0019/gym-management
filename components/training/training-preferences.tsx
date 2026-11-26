"use client";

import { useState, type FormEvent } from "react";
import { Cloud, Download, HardDrive, Settings2, Target, Trash2 } from "lucide-react";
import { useLiveQuery } from "dexie-react-hooks";
import { Button } from "@/components/ui/primitives";
import type { TrainingProfile } from "@/lib/training/db";
import { localDate } from "@/lib/training/date";
import { useDatabase, useTraining } from "@/lib/training/workspace";
import { useTrainingProfile } from "./hooks";
import { TrainingConflict, type ConflictChoice } from "@/lib/training/snapshot";
import { syncTrainingJournal } from "@/lib/training/sync";
import { Modal } from "./modal";

const goals = ["Strength", "Build muscle", "Lose fat", "Stay active"] as const;
const experiences = ["Beginner", "Intermediate", "Advanced"] as const;

export function TrainingSetup({
  profile,
  open,
  onOpenChange,
  notify,
}: {
  profile: TrainingProfile;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  notify: (message: string) => void;
}) {
  const db = useDatabase();
  const [days, setDays] = useState(profile.days);
  const [experience, setExperience] = useState(profile.experience);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const plan = days <= 3 ? "Full body" : days === 4 ? "Upper / lower" : "Push / pull / legs";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    try {
      await db.profiles.put({
        ...profile,
        goal: data.get("goal") as TrainingProfile["goal"],
        experience,
        days,
        unit: data.get("unit") === "lb" ? "lb" : "kg",
        onboarded: true,
      });
      onOpenChange(false);
      notify("Training preferences saved.");
    } catch {
      setError("Could not save your preferences.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title="Set up your training" description="Pick a goal, schedule, and units. You can edit these anytime in Profile.">
      <form className="form-stack" onSubmit={save}>
        <label className="field">
          Training goal
          <select name="goal" defaultValue={profile.goal}>
            {goals.map((goal) => (
              <option key={goal}>{goal}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Experience
          <select name="experience" value={experience} onChange={(event) => setExperience(event.target.value as TrainingProfile["experience"])}>
            {experiences.map((level) => (
              <option key={level}>{level}</option>
            ))}
          </select>
        </label>
        <div className="input-pair">
          <label className="field">
            Training days per week
            <select name="days" value={days} onChange={(event) => setDays(Number(event.target.value))}>
              {[1, 2, 3, 4, 5, 6, 7].map((day) => (
                <option key={day}>{day}</option>
              ))}
            </select>
          </label>
          <label className="field">
            Weight unit
            <select name="unit" defaultValue={profile.unit}>
              <option value="kg">Kilograms (kg)</option>
              <option value="lb">Pounds (lb)</option>
            </select>
          </label>
        </div>
        <div className="plan-preview">
          <Target size={19} />
          <span>
            <small>Suggested split</small>
            <strong>
              {plan} · {days} {days === 1 ? "day" : "days"} per week
            </strong>
          </span>
        </div>
        {error && (
          <p className="toast toast--error" role="alert">
            {error}
          </p>
        )}
        <Button disabled={saving} type="submit">
          Save training preferences
        </Button>
      </form>
    </Modal>
  );
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const csvCell = (value: string | number | null) => {
  if (value === null) return "";
  if (typeof value === "number") return String(value);
  const safe = /^[\s]*[=+\-@]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
};

export function TrainingDataPanel({ accountId }: { accountId: string }) {
  const { db, notify } = useTraining();
  const profile = useTrainingProfile();
  const [setupOpen, setSetupOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [conflict, setConflict] = useState(false);
  const lastSync = useLiveQuery(() => db.cloudState.get("journal"), [db]);

  async function sync(choice?: ConflictChoice) {
    setSyncing(true);
    setError("");
    setConflict(false);
    try {
      await syncTrainingJournal(db, accountId, choice);
      notify("Training journal synced.");
    } catch (error) {
      setConflict(error instanceof TrainingConflict);
      setError(error instanceof Error && error.name !== "ZodError" ? error.message : "Couldn’t sync the training journal.");
    } finally {
      setSyncing(false);
    }
  }

  async function exportData(format: "json" | "csv") {
    setError("");
    try {
      const backup = await db.transaction("r", db.tables, async () => ({
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        profiles: await db.profiles.toArray(),
        workouts: await db.workouts.toArray(),
        exercises: await db.workoutExercises.toArray(),
        sets: await db.sets.toArray(),
        customExercises: await db.customExercises.toArray(),
        favourites: await db.favourites.toArray(),
        foodLogs: await db.foodLogs.toArray(),
        nutritionGoals: await db.nutritionGoals.toArray(),
        customFoods: await db.customFoods.toArray(),
      }));
      if (format === "json") {
        download(`kd-fitness-training-${localDate()}.json`, JSON.stringify(backup, null, 2), "application/json");
      } else {
        const exercises = new Map(backup.exercises.map((item) => [item.id, item]));
        const workouts = new Map(backup.workouts.map((item) => [item.id, item]));
        const rows = [
          ["date", "workout", "exercise", "set", "weight", "unit", "reps", "type", "effort_kind", "effort_value"],
          ...backup.sets.map((set) => [
            workouts.get(set.workoutId)?.localDate ?? "",
            workouts.get(set.workoutId)?.title ?? "",
            exercises.get(set.workoutExerciseId)?.name ?? "",
            set.position,
            set.weight,
            set.unit,
            set.reps,
            set.type,
            set.effort?.kind ?? "",
            set.effort?.value ?? null,
          ]),
        ];
        download(
          `kd-fitness-sets-${localDate()}.csv`,
          rows.map((row) => row.map(csvCell).join(",")).join("\r\n"),
          "text/csv;charset=utf-8",
        );
      }
      notify(`${format.toUpperCase()} export ready.`);
    } catch {
      setError("Could not export the training data stored on this device.");
    }
  }

  async function clearData() {
    setBusy(true);
    setError("");
    try {
      await db.clearWorkspace();
      setDeleting(false);
      notify("Local workout and nutrition data cleared.");
    } catch {
      setError("Could not clear local training data.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="stack">
      <section className="card stack">
        <div className="row between">
          <div className="row">
            <span className="glyph-box">
              <Target size={19} />
            </span>
            <h3>Training preferences</h3>
          </div>
          <Button type="button" variant="ghost" onClick={() => setSetupOpen(true)}>
            <Settings2 size={17} /> Edit
          </Button>
        </div>
        <dl className="settings-list">
          <div>
            <dt>Goal</dt>
            <dd>{profile.goal}</dd>
          </div>
          <div>
            <dt>Experience</dt>
            <dd>{profile.experience}</dd>
          </div>
          <div>
            <dt>Weekly goal</dt>
            <dd>{profile.days} days</dd>
          </div>
          <div>
            <dt>Weight unit</dt>
            <dd>{profile.unit.toUpperCase()}</dd>
          </div>
        </dl>
      </section>

      <section className="card stack">
        <div className="row">
          <span className="glyph-box">
            <HardDrive size={19} />
          </span>
          <div>
            <h3>Workout &amp; nutrition data</h3>
            <p className="muted">Sync completed workouts and meals across devices, or export a local copy.</p>
          </div>
        </div>
        <div className="form-actions">
          <Button type="button" variant="ghost" disabled={syncing || busy} onClick={() => void sync()}>
            <Cloud size={17} /> {syncing ? "Syncing…" : "Sync journal"}
          </Button>
          {conflict && <>
            <Button type="button" variant="ghost" disabled={syncing || busy} onClick={() => void sync("local")}>Keep this device’s edits</Button>
            <Button type="button" variant="ghost" disabled={syncing || busy} onClick={() => void sync("cloud")}>Keep cloud edits</Button>
          </>}
          <Button type="button" variant="ghost" onClick={() => exportData("json")}>
            <Download size={17} /> Export JSON
          </Button>
          <Button type="button" variant="ghost" onClick={() => exportData("csv")}>
            <Download size={17} /> Export sets CSV
          </Button>
          <Button
            type="button"
            variant="danger"
            disabled={syncing || busy}
            onClick={() => {
              setError("");
              setConflict(false);
              setDeleting(true);
            }}
          >
            <Trash2 size={17} /> Clear journal
          </Button>
        </div>
        {lastSync?.savedAt && <p className="muted">Cloud journal updated {new Date(lastSync.savedAt).toLocaleString()}.</p>}
        {error && !deleting && (
          <p className="toast toast--error" role="alert">
            {error}
          </p>
        )}
      </section>

      {setupOpen && <TrainingSetup open profile={profile} onOpenChange={setSetupOpen} notify={notify} />}

      <Modal
        open={deleting}
        onOpenChange={(open) => {
          if (!busy) setDeleting(open);
        }}
        title="Clear local training journal?"
        description="This clears workouts, meals, and preferences from this browser. You can recover a previously synced journal with Sync journal."
      >
        {error && (
          <p className="toast toast--error" role="alert">
            {error}
          </p>
        )}
        <div className="form-actions">
          <Button type="button" variant="ghost" disabled={busy} onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button type="button" variant="danger" disabled={busy} onClick={clearData}>
            Clear journal
          </Button>
        </div>
      </Modal>
    </div>
  );
}
