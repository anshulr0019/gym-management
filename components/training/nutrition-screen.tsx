"use client";

import { useState, type FormEvent } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { BookOpen, Calculator, ChevronLeft, ChevronRight, Coffee, Moon, Pencil, Plus, Settings2, Sparkles, Sun, Utensils } from "lucide-react";
import { Button, IconButton } from "@/components/ui/primitives";
import { localDate, localDateAtNoon, shiftLocalDate, weekDays } from "@/lib/training/date";
import {
  activityLevels,
  estimateMaintenance,
  foodTotals,
  goalSchema,
  meals,
  sumNutrients,
  type Food,
  type FoodLog,
  type Meal,
  type NutritionGoals,
  type Nutrients,
} from "@/lib/training/nutrition";
import { getRecentFoods } from "@/lib/training/nutrition-db";
import { useDatabase, useTraining } from "@/lib/training/workspace";
import { FoodEntry } from "./food-entry";
import { GoalPlanner } from "./goal-planner";
import { useFoods, useToday, useTrainingProfile } from "./hooks";
import { MealBuilder } from "./meal-builder";
import { Modal } from "./modal";
import { gramLabel, kcalLabel, portionLabel } from "./nutrition-controls";

const mealIcons = { Breakfast: Coffee, Lunch: Sun, Dinner: Moon, Snacks: Utensils };
const macroLabels = { protein: "Protein", carbs: "Carbs", fat: "Fat" } as const;
const macroKeys = Object.keys(macroLabels) as (keyof typeof macroLabels)[];

type ModalState =
  | { kind: "goals" | "planner" }
  | { kind: "entry"; meal?: Meal; entry?: FoodLog }
  | { kind: "assistant" | "recipe"; food?: Food; meal: Meal };

export function NutritionScreen() {
  const db = useDatabase();
  const { notify } = useTraining();
  const { day: currentDay } = useToday();
  const profile = useTrainingProfile();
  const [chosenDay, setChosenDay] = useState("");
  const [modal, setModal] = useState<ModalState>();
  const day = chosenDay || currentDay;
  const week = weekDays(localDateAtNoon(day));
  const firstDay = localDate(week[0]);
  const lastDay = localDate(week[6]);
  const weekEntries = useLiveQuery(
    () => db.foodLogs.where("date").between(firstDay, lastDay, true, true).sortBy("createdAt"),
    [db, firstDay, lastDay],
    [],
  );
  const showRecents = modal?.kind === "entry";
  const recentFoods = useLiveQuery(() => (showRecents ? getRecentFoods(db, currentDay) : []), [db, currentDay, showRecents], []);
  const goals = useLiveQuery(() => db.nutritionGoals.get("daily"), [db]);
  const catalog = useFoods();

  const logged = weekEntries
    .filter((entry) => entry.date === day)
    .flatMap((entry) => {
      const entryTotals = foodTotals(entry.food, entry.amount, entry.unit);
      return entryTotals ? [{ entry, totals: entryTotals }] : [];
    });
  const totals = sumNutrients(logged.map((row) => row.totals));

  function onSaved(message: string) {
    setModal(undefined);
    notify(message);
  }

  return (
    <div className="stack nutrition-screen">
      <div className="row between training-header-row">
        <div>
          <p className="eyebrow">Daily journal</p>
          <h1>Nutrition</h1>
        </div>
        <div className="nutrition-actions">
          <Button type="button" onClick={() => setModal({ kind: "entry" })}>
            <Plus size={19} /> Log food
          </Button>
          <Button type="button" variant="ghost" onClick={() => setModal({ kind: "assistant", meal: "Lunch" })}>
            <Sparkles size={17} /> Meal assistant
          </Button>
          <Button type="button" variant="ghost" onClick={() => setModal({ kind: "recipe", meal: "Lunch" })}>
            <BookOpen size={17} /> Create recipe
          </Button>
        </div>
      </div>

      <DiaryCalendar
        day={day}
        today={currentDay}
        week={week}
        loggedDates={new Set(weekEntries.map((entry) => entry.date))}
        onChoose={(date) => setChosenDay(date === currentDay ? "" : date)}
      />

      <DailyNutrition
        totals={totals}
        goals={goals}
        onGoals={() => setModal({ kind: "goals" })}
        onPlan={() => setModal({ kind: "planner" })}
      />

      <section className="meal-diary" aria-labelledby="meal-diary-title">
        <h2 id="meal-diary-title">Meal diary</h2>
        <div className="nutrition-meals">
          {meals.map((meal) => (
            <MealCard
              key={meal}
              meal={meal}
              rows={logged.filter((row) => row.entry.meal === meal)}
              onEntry={(entry) => setModal({ kind: "entry", meal, entry })}
            />
          ))}
        </div>
      </section>

      {modal?.kind === "goals" && <GoalEditor goals={goals} onClose={() => setModal(undefined)} onSaved={onSaved} />}
      {modal?.kind === "planner" && <GoalPlanner profile={profile} onClose={() => setModal(undefined)} onSaved={onSaved} />}
      {modal?.kind === "entry" && (
        <FoodEntry
          date={day}
          meal={modal.meal}
          entry={modal.entry}
          foods={catalog.foods}
          recents={recentFoods}
          loading={catalog.loading}
          catalogError={catalog.error}
          retryCatalog={catalog.retry}
          onClose={() => setModal(undefined)}
          onSaved={onSaved}
          onRecipe={(food, meal) => setModal({ kind: "recipe", food, meal })}
        />
      )}
      {(modal?.kind === "recipe" || modal?.kind === "assistant") && (
        <MealBuilder
          kind={modal.kind}
          date={day}
          foods={catalog.foods}
          catalogLoading={catalog.loading}
          initialMeal={modal.meal}
          initialFood={modal.food}
          onClose={() => setModal(undefined)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

function DiaryCalendar({
  day,
  today,
  week,
  loggedDates,
  onChoose,
}: {
  day: string;
  today: string;
  week: Date[];
  loggedDates: Set<string>;
  onChoose: (date: string) => void;
}) {
  const selected = localDateAtNoon(day);
  return (
    <section className="diary-calendar" aria-label="Diary date">
      <div className="diary-calendar-heading">
        <div className="diary-day-title" aria-live="polite">
          <strong>{day === today ? "Today" : selected.toLocaleDateString(undefined, { weekday: "long" })}</strong>
          <time dateTime={day}>{selected.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}</time>
        </div>
        <div className="diary-navigation">
          {day !== today && (
            <Button type="button" variant="ghost" onClick={() => onChoose("")}>
              Back to today
            </Button>
          )}
          <IconButton label="Previous day" onClick={() => onChoose(shiftLocalDate(day, -1))}>
            <ChevronLeft size={18} />
          </IconButton>
          <IconButton label="Next day" onClick={() => onChoose(shiftLocalDate(day, 1))}>
            <ChevronRight size={18} />
          </IconButton>
        </div>
      </div>
      <div className="diary-week" role="group" aria-label="Days of the week">
        {week.map((date) => {
          const key = localDate(date);
          const hasFood = loggedDates.has(key);
          return (
            <button key={key} type="button" className="diary-day" aria-pressed={day === key} onClick={() => onChoose(key)}>
              <span>{date.toLocaleDateString(undefined, { weekday: "short" })}</span>
              <strong>{date.getDate()}</strong>
              <span className="sr-only">
                {date.toLocaleDateString(undefined, { month: "long", year: "numeric" })}
                {key === today ? ", today" : ""}
                {hasFood ? ", food logged" : ""}
              </span>
              <span className={hasFood ? "diary-day-mark has-food" : "diary-day-mark"} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

function DailyNutrition({
  totals,
  goals,
  onGoals,
  onPlan,
}: {
  totals: Nutrients;
  goals?: NutritionGoals;
  onGoals: () => void;
  onPlan: () => void;
}) {
  const remaining = goals ? goals.kcal - totals.kcal : null;

  return (
    <section className="card daily-nutrition" aria-labelledby="daily-nutrition-title">
      <div className="card-heading">
        <h2 id="daily-nutrition-title">Daily totals</h2>
        <div className="nutrition-target-actions">
          <Button type="button" variant="ghost" onClick={onPlan}>
            <Calculator size={17} /> Goal planner
          </Button>
          <Button type="button" variant="ghost" onClick={onGoals}>
            <Settings2 size={17} /> {goals ? "Edit targets" : "Set targets"}
          </Button>
        </div>
      </div>
      <div className="daily-nutrition-data">
        <div className="calorie-summary">
          <p className="calorie-total">
            <strong data-testid="daily-calories">{kcalLabel(totals.kcal)}</strong> kcal logged
          </p>
          {goals && remaining !== null && (
            <>
              <progress className="calorie-progress" aria-label="Daily calorie target" value={Math.min(totals.kcal, goals.kcal)} max={goals.kcal} />
              <p className="calorie-target">
                <span>{kcalLabel(goals.kcal)} kcal target</span>
                <strong>
                  {kcalLabel(Math.abs(remaining))} kcal {remaining < 0 ? "over" : "left"}
                </strong>
              </p>
            </>
          )}
        </div>
        <dl className="macro-targets">
          {macroKeys.map((key) => {
            const target = goals?.[key];
            return (
              <div key={key}>
                <dt>{macroLabels[key]}</dt>
                <dd>
                  <strong>
                    {gramLabel(totals[key])}
                    <span> g</span>
                  </strong>
                  {target && (
                    <>
                      <small>{gramLabel(target)} g target</small>
                      <progress className="calorie-progress" aria-label={`${macroLabels[key]} intake`} value={Math.min(target, totals[key])} max={target} />
                    </>
                  )}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </section>
  );
}

function MealCard({
  meal,
  rows,
  onEntry,
}: {
  meal: Meal;
  rows: { entry: FoodLog; totals: Nutrients }[];
  onEntry: (entry?: FoodLog) => void;
}) {
  const Icon = mealIcons[meal];
  const energy = rows.reduce((sum, row) => sum + row.totals.kcal, 0);
  return (
    <section className="card nutrition-meal" aria-label={meal}>
      <div className="meal-heading">
        <div className="meal-title">
          <Icon size={18} aria-hidden="true" />
          <div>
            <h3>{meal}</h3>
            <span className="meal-calories">
              <strong>{kcalLabel(energy)}</strong> kcal
            </span>
          </div>
        </div>
        <Button type="button" variant="ghost" aria-label={`Add food to ${meal.toLowerCase()}`} onClick={() => onEntry()}>
          <Plus size={16} /> Add food
        </Button>
      </div>
      {rows.length > 0 && (
        <ul aria-label={`${meal} foods`} className="meal-food-list">
          {rows.map(({ entry, totals }) => (
            <li key={entry.id}>
              <button type="button" className="meal-food-row" onClick={() => onEntry(entry)}>
                <span>
                  <strong>
                    <span className="sr-only">Edit </span>
                    {entry.food.name}
                  </strong>
                  <small>
                    {portionLabel(entry)} · P {gramLabel(totals.protein)} g · C {gramLabel(totals.carbs)} g · F {gramLabel(totals.fat)} g
                  </small>
                </span>
                <span className="meal-food-kcal">
                  <strong>{kcalLabel(totals.kcal)}</strong>
                  <small>kcal</small>
                </span>
                <Pencil size={14} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function GoalEditor({
  goals,
  onClose,
  onSaved,
}: {
  goals?: NutritionGoals;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const db = useDatabase();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [calories, setCalories] = useState(goals ? String(goals.kcal) : "");

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const optional = (key: string) => (fields.get(key) ? Number(fields.get(key)) : null);
    const parsed = goalSchema.safeParse({
      kcal: Number(fields.get("kcal")),
      protein: optional("protein"),
      carbs: optional("carbs"),
      fat: optional("fat"),
    });
    if (!parsed.success) {
      setError("Enter a calorie target and valid macro amounts.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await db.nutritionGoals.put({ id: "daily", ...parsed.data });
      onSaved("Daily targets saved.");
    } catch {
      setError("Could not save daily targets.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title="Daily targets"
      description="Enter your calorie target. Macro targets are optional."
      className="nutrition-dialog"
    >
      <form className="form-stack" onSubmit={save}>
        <label className="field">
          Calories (kcal)
          <input
            name="kcal"
            type="number"
            min="1"
            max="20000"
            inputMode="numeric"
            required
            value={calories}
            onChange={(event) => setCalories(event.target.value)}
          />
        </label>
        <div className="nutrition-goal-fields">
          {macroKeys.map((key) => (
            <label key={key} className="field">
              {macroLabels[key]} (g)
              <input name={key} type="number" min="0.1" max="2000" step="any" inputMode="decimal" defaultValue={goals?.[key] ?? ""} />
            </label>
          ))}
        </div>
        {error && (
          <p role="alert" className="toast toast--error">
            {error}
          </p>
        )}
        <Button type="submit" disabled={busy}>
          Save targets
        </Button>
      </form>
      <MaintenanceEstimator onApply={(kcal) => setCalories(String(kcal))} />
    </Modal>
  );
}

function MaintenanceEstimator({ onApply }: { onApply: (kcal: number) => void }) {
  const [estimate, setEstimate] = useState<number | null>();

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setEstimate(
      estimateMaintenance({
        age: Number(fields.get("age")),
        heightCm: Number(fields.get("height")),
        weightKg: Number(fields.get("weight")),
        activity: fields.get("activity"),
        equation: fields.get("equation"),
      }),
    );
  }

  return (
    <details className="maintenance-estimator">
      <summary>Estimate maintenance calories</summary>
      <form className="form-stack" onSubmit={calculate} onChange={() => setEstimate(undefined)}>
        <p className="muted food-source">
          An estimate for weight maintenance for adults 19 and older.{" "}
          <a
            href="https://www.canada.ca/en/health-canada/services/food-nutrition/healthy-eating/dietary-reference-intakes/tables/equations-estimate-energy-requirement.html"
            target="_blank"
            rel="noreferrer"
          >
            DRI equations
          </a>
        </p>
        <div className="nutrition-goal-fields">
          <label className="field">
            Age
            <input name="age" required type="number" min="19" max="120" inputMode="numeric" />
          </label>
          <label className="field">
            Height (cm)
            <input name="height" required type="number" min="50" max="300" step="any" inputMode="decimal" />
          </label>
          <label className="field">
            Weight (kg)
            <input name="weight" required type="number" min="15" max="500" step="any" inputMode="decimal" />
          </label>
        </div>
        <div className="input-pair">
          <label className="field">
            Sex for equation
            <select name="equation" defaultValue="" required>
              <option value="">Select</option>
              <option>Female</option>
              <option>Male</option>
            </select>
          </label>
          <label className="field">
            Typical activity
            <select name="activity" defaultValue="" required>
              <option value="">Select</option>
              {activityLevels.map((label) => (
                <option key={label}>{label}</option>
              ))}
            </select>
          </label>
        </div>
        {estimate === null && (
          <p role="alert" className="toast toast--error">
            Check the values for the adult equation.
          </p>
        )}
        {typeof estimate === "number" && (
          <div className="food-preview" role="status">
            <strong>≈ {kcalLabel(estimate)} kcal/day</strong>
          </div>
        )}
        <div className="form-actions">
          <Button type="submit" variant="ghost">
            Calculate estimate
          </Button>
          {typeof estimate === "number" && (
            <Button type="button" onClick={() => onApply(estimate)}>
              Use estimate
            </Button>
          )}
        </div>
      </form>
    </details>
  );
}
