import { z } from "zod";
import { exerciseSchema, setInputSchema, units } from "./workout";
import { foodSchema, goalSchema, nutritionLogSchema } from "./nutrition";

const id = z.string().min(1).max(160);
const timestamp = z.number().int().nonnegative();
const session = z.object({
  id,
  title: z.string(),
  status: z.literal("finished"),
  startedAt: timestamp,
  finishedAt: timestamp.optional(),
  updatedAt: timestamp,
  localDate: z.iso.date(),
  notes: z.string(),
  exercises: z.array(z.object({
    id,
    exerciseId: id,
    name: z.string(),
    muscle: z.string(),
    position: z.number().int().nonnegative(),
    restSeconds: z.number().int().nonnegative(),
    notes: z.string(),
    sets: z.array(setInputSchema.extend({
      id,
      position: z.number().int().nonnegative(),
      loadGrams: z.number().int().nonnegative().nullable(),
      completedAt: timestamp,
      restSeconds: z.number().int().nonnegative(),
      source: z.enum(["manual", "quick-log"]),
    })),
  })),
});

export const trainingSnapshot = z.object({
  profiles: z.array(z.object({
    id: z.literal("member"),
    goal: z.enum(["Strength", "Build muscle", "Lose fat", "Stay active"]),
    experience: z.enum(["Beginner", "Intermediate", "Advanced"]),
    days: z.number().int().min(1).max(7),
    unit: z.enum(units),
    onboarded: z.boolean(),
  })),
  workouts: z.array(session),
  favourites: z.array(z.object({ id })),
  customExercises: z.array(exerciseSchema),
  foodLogs: z.array(nutritionLogSchema.extend({ id, createdAt: timestamp })),
  nutritionGoals: z.array(goalSchema.extend({ id: z.literal("daily") })),
  customFoods: z.array(foodSchema),
});

export type TrainingSnapshot = z.infer<typeof trainingSnapshot>;
export const emptySnapshot: TrainingSnapshot = {
  profiles: [], workouts: [], favourites: [], customExercises: [], foodLogs: [], nutritionGoals: [], customFoods: [],
};
export const cloudJournal = z.object({
  version: z.number().int().nonnegative(),
  snapshot: trainingSnapshot.nullable(),
  savedAt: z.string().nullable(),
});

export const journalRequest = z.object({
  accountId: z.uuid(),
  version: z.number().int().nonnegative(),
  snapshot: trainingSnapshot,
});

export const maxJournalBytes = 2_000_000;

function same(a: unknown, b: unknown) {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class TrainingConflict extends Error {}

export type ConflictChoice = "local" | "cloud";

function mergeRows<T extends { id: string }>(base: T[], local: T[], remote: T[], choice?: ConflictChoice): T[] {
  const index = (rows: T[]) => new Map(rows.map((row) => [row.id, row]));
  const [previous, current, cloud] = [base, local, remote].map(index);
  const ids = new Set([...previous.keys(), ...current.keys(), ...cloud.keys()]);
  return Array.from(ids).sort().flatMap((key) => {
    const before = previous.get(key);
    const mine = current.get(key);
    const theirs = cloud.get(key);
    const localChanged = !same(mine, before);
    const conflict = localChanged && !same(theirs, before) && !same(mine, theirs);
    if (conflict && !choice) {
      throw new TrainingConflict("An entry changed on two devices. Choose which device's version to keep.");
    }
    const row = localChanged && !(conflict && choice === "cloud") ? mine : theirs;
    return row ? [row] : [];
  });
}

export function mergeSnapshots(base: TrainingSnapshot, local: TrainingSnapshot, remote: TrainingSnapshot, choice?: ConflictChoice): TrainingSnapshot {
  return {
    profiles: mergeRows(base.profiles, local.profiles, remote.profiles, choice),
    workouts: mergeRows(base.workouts, local.workouts, remote.workouts, choice),
    favourites: mergeRows(base.favourites, local.favourites, remote.favourites, choice),
    customExercises: mergeRows(base.customExercises, local.customExercises, remote.customExercises, choice),
    foodLogs: mergeRows(base.foodLogs, local.foodLogs, remote.foodLogs, choice),
    nutritionGoals: mergeRows(base.nutritionGoals, local.nutritionGoals, remote.nutritionGoals, choice),
    customFoods: mergeRows(base.customFoods, local.customFoods, remote.customFoods, choice),
  };
}
