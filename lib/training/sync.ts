import type { TrainingDB } from "./db";
import { cloudJournal, emptySnapshot, maxJournalBytes, mergeSnapshots, trainingSnapshot, type ConflictChoice, type TrainingSnapshot } from "./snapshot";

function groupBy<T>(rows: T[], getKey: (row: T) => string) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = getKey(row);
    const existing = groups.get(key);
    if (existing) existing.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

async function readSnapshot(db: TrainingDB): Promise<TrainingSnapshot> {
  const [workouts, exercises, sets, profiles, favourites, customExercises, foodLogs, nutritionGoals, customFoods] = await Promise.all([
    db.workouts.toArray(), db.workoutExercises.toArray(), db.sets.toArray(), db.profiles.toArray(), db.favourites.toArray(),
    db.customExercises.toArray(), db.foodLogs.toArray(), db.nutritionGoals.toArray(), db.customFoods.toArray(),
  ]);
  const byWorkout = groupBy(exercises, (item) => item.workoutId);
  const byExercise = groupBy(sets, (item) => item.workoutExerciseId);
  return trainingSnapshot.parse({
    workouts: workouts.filter((workout) => workout.status === "finished").map((workout) => ({
      ...workout,
      exercises: (byWorkout.get(workout.id) ?? []).map((item) => ({
        ...item, sets: byExercise.get(item.id) ?? [],
      })),
    })),
    profiles, favourites, customExercises, foodLogs, nutritionGoals, customFoods,
  });
}

async function writeSnapshot(db: TrainingDB, snapshot: TrainingSnapshot) {
  const completed = await db.workouts.filter((row) => row.status === "finished").primaryKeys();
  const { workouts, profiles, favourites, customExercises, foodLogs, nutritionGoals, customFoods } = snapshot;
  await Promise.all([
    db.workouts.bulkDelete(completed),
    db.workoutExercises.where("workoutId").anyOf(completed).delete(),
    db.sets.where("workoutId").anyOf(completed).delete(),
    db.profiles.clear(), db.favourites.clear(), db.customExercises.clear(), db.foodLogs.clear(),
    db.nutritionGoals.clear(), db.customFoods.clear(),
  ]);
  await Promise.all([
    db.workouts.bulkPut(workouts.map(({ exercises, ...workout }) => workout)),
    db.workoutExercises.bulkPut(workouts.flatMap((workout) => workout.exercises.map(({ sets, ...exercise }) => ({ ...exercise, workoutId: workout.id })))),
    db.sets.bulkPut(workouts.flatMap((workout) => workout.exercises.flatMap((exercise) => exercise.sets.map((set) => ({
      ...set, workoutId: workout.id, workoutExerciseId: exercise.id, exerciseId: exercise.exerciseId,
    }))))),
    db.profiles.bulkPut(profiles), db.favourites.bulkPut(favourites), db.customExercises.bulkPut(customExercises),
    db.foodLogs.bulkPut(foodLogs), db.nutritionGoals.bulkPut(nutritionGoals), db.customFoods.bulkPut(customFoods),
  ]);
}

export async function syncTrainingJournal(db: TrainingDB, accountId: string, choice?: ConflictChoice) {
  const [local, state] = await db.transaction("r", db.tables, () => Promise.all([readSnapshot(db), db.cloudState.get("journal")]));
  const response = await fetch("/api/training-sync", { cache: "no-store" });
  if (!response.ok) throw new Error("Couldn’t load your cloud journal. Sign in and try again.");
  const payload = await response.json();
  if (payload.accountId !== accountId) throw new Error("The signed-in account changed. Reload Profile and try again.");
  const remote = cloudJournal.parse(payload);
  const merged = mergeSnapshots(state?.snapshot ?? emptySnapshot, local, remote.snapshot ?? emptySnapshot, choice);
  const request = JSON.stringify({ accountId, version: remote.version, snapshot: merged });
  if (new TextEncoder().encode(request).length > maxJournalBytes) {
    throw new Error("Your journal exceeds the cloud storage limit. You can still export it below.");
  }
  // Sorting both snapshots by ID makes this comparison independent of IndexedDB or server key order.
  const cloud = mergeSnapshots(emptySnapshot, remote.snapshot ?? emptySnapshot, emptySnapshot);
  let savedAt = remote.savedAt;
  if (JSON.stringify(merged) !== JSON.stringify(cloud)) {
    const written = await fetch("/api/training-sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: request });
    const result = await written.json();
    if (!written.ok) throw new Error(result.error ?? "Couldn’t save your cloud journal.");
    savedAt = cloudJournal.parse(result).savedAt;
  }
  await db.transaction("rw", db.tables, async () => {
    const current = await readSnapshot(db);
    // Keep changes made in this browser while the network request was in flight.
    await writeSnapshot(db, mergeSnapshots(local, current, merged, "local"));
    await db.cloudState.put({ id: "journal", snapshot: merged, savedAt });
  });
  return savedAt;
}
