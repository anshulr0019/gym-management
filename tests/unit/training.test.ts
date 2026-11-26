import { describe, expect, test } from "vitest";
import { exerciseAreas, matchesExerciseFocus } from "@/lib/training/exercise-focus";
import { buildGoalPlan } from "@/lib/training/goal-plan";
import { estimateMaintenance, foodTotals, parseMealText } from "@/lib/training/nutrition";
import { matchExercise, parseQuickLog } from "@/lib/training/quick-log";
import { summarizeTraining } from "@/lib/training/training-progress";
import type { Exercise } from "@/lib/training/workout";

describe("training domain", () => {
  test("parses Quick Log lines and matches catalog exercises", () => {
    const lines = parseQuickLog("Bench Press 60kg x 8, 8, 6\nSquat 5x5 @ 100\nWarmup jog 10m", "kg");
    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({ kind: "sets", name: "Bench Press" });
    if (lines[0].kind === "sets") {
      expect(lines[0].sets).toHaveLength(3);
      expect(lines[0].sets[0].weight).toBe(60);
    }
    expect(lines[1]).toMatchObject({ kind: "sets", name: "Squat" });
    if (lines[1].kind === "sets") {
      expect(lines[1].sets).toHaveLength(5);
      expect(lines[1].sets[0].weight).toBe(100);
    }
    expect(lines[2]).toMatchObject({ kind: "note" });

    const catalog: Exercise[] = [
      {
        id: "catalog:Barbell_Bench_Press",
        name: "Barbell Bench Press",
        aliases: ["Bench Press"],
        muscle: "chest",
        secondary: ["triceps", "shoulders"],
        equipment: "barbell",
        level: "beginner",
        movement: "compound",
        cues: [],
        images: [],
      },
    ];
    expect(matchExercise("Bench Press", catalog).exact?.id).toBe("catalog:Barbell_Bench_Press");
    expect(exerciseAreas(catalog[0], "chest")).toEqual(["middle"]);
    expect(matchesExerciseFocus(catalog[0], "triceps", "", true)).toBe(true);
  });

  test("calculates nutrition portions, offline meal drafts, and adult goal plan", () => {
    const draft = parseMealText("2 rotis, 1 katori dal, 100 g paneer");
    expect(draft?.items).toHaveLength(3);
    expect(draft?.items[0]).toMatchObject({ name: "rotis", amount: 2, unit: "piece" });
    expect(draft?.items[1]).toMatchObject({ name: "dal", amount: 1, unit: "katori" });
    expect(draft?.items[2]).toMatchObject({ name: "paneer", amount: 100, unit: "g" });

    const maintenance = estimateMaintenance({ equation: "Male", activity: "Active", age: 26, heightCm: 175, weightKg: 72 });
    expect(maintenance).toBeGreaterThan(2000);

    const plan = buildGoalPlan({
      goal: "Build muscle",
      age: 26,
      heightCm: 175,
      weightKg: 72,
      equation: "Male",
      activity: "Active",
      trainingDays: 4,
      experience: "Intermediate",
    });
    expect(plan?.targets?.kcal).toBeGreaterThan(2000);
    expect(plan?.training.name).toBe("Four-day upper/lower split");

    const totals = foodTotals(
      {
        id: "roti",
        name: "Roti",
        aliases: [],
        per100g: { kcal: 297, protein: 9.8, carbs: 55.8, fat: 3.7 },
        portions: [{ unit: "piece", label: "roti", grams: 40 }],
        source: { kind: "Label estimate" },
      },
      2,
      "piece",
    );
    expect(Math.round(totals?.kcal ?? 0)).toBe(238);
  });

  test("summarizes weekly training volume and heaviest sets", () => {
    const summary = summarizeTraining(
      [
        {
          id: "w1",
          title: "Push",
          status: "finished",
          startedAt: 1000,
          finishedAt: 1000 + 45 * 60_000,
          updatedAt: 1000,
          localDate: "2026-11-24",
          notes: "",
        },
      ],
      [
        {
          id: "s1",
          workoutId: "w1",
          workoutExerciseId: "we1",
          exerciseId: "bench",
          position: 1,
          weight: 80,
          unit: "kg",
          reps: 5,
          type: "Working",
          effort: null,
          loadGrams: 80_000,
          completedAt: 2000,
          restSeconds: 90,
          source: "manual",
        },
      ],
      "2026-11-26",
      4,
    );
    expect(summary.workouts).toHaveLength(1);
    expect(summary.minutes).toBe(45);
    expect(summary.setCount).toBe(1);
    expect(summary.volume).toBe(400_000);
    expect(summary.bestSets[0]?.id).toBe("s1");
  });
});
