"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { localDate, localDateAtNoon } from "@/lib/training/date";
import { foodSchema } from "@/lib/training/nutrition";
import { useDatabase, useTraining } from "@/lib/training/workspace";
import { exerciseSchema } from "@/lib/training/workout";

export function createCatalogLoader<T>(path: string, decode: (value: unknown) => T[]) {
  let request: Promise<T[]> | undefined;

  return function load() {
    request ??= fetch(path)
      .then(async (response) => {
        if (!response.ok) throw new Error(`Could not load ${path}.`);
        return decode(await response.json());
      })
      .catch((error: unknown) => {
        request = undefined;
        throw error;
      });
    return request;
  };
}

export function useBundledCatalog<T>(load: () => Promise<T[]>) {
  const [items, setItems] = useState<T[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    load()
      .then((data) => {
        if (active) setItems(data);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [load, attempt]);

  function retry() {
    setError(false);
    setAttempt((previous) => previous + 1);
  }

  return { items, loading: !items && !error, error, retry };
}

const exerciseListSchema = exerciseSchema.array();
const loadExercises = createCatalogLoader("/data/exercises.json", (data) => exerciseListSchema.parse(data));

export function useCatalog() {
  const db = useDatabase();
  const custom = useLiveQuery(() => db.customExercises.toArray(), [db]);
  const { items, ...status } = useBundledCatalog(loadExercises);
  const exercises = useMemo(() => [...(custom ?? []), ...(items ?? [])], [custom, items]);
  return { exercises, ...status };
}

const foodListSchema = foodSchema.array();
const loadFoods = createCatalogLoader("/data/foods.json", (data) => foodListSchema.parse(data));

export function useFoods() {
  const db = useDatabase();
  const custom = useLiveQuery(() => db.customFoods.toArray(), [db]);
  const { items, ...status } = useBundledCatalog(loadFoods);
  const foods = useMemo(() => [...(custom ?? []), ...(items ?? [])], [custom, items]);
  return { foods, ...status };
}

function subscribeDate(change: () => void) {
  document.addEventListener("visibilitychange", change);
  const interval = window.setInterval(change, 30_000);
  return () => {
    document.removeEventListener("visibilitychange", change);
    window.clearInterval(interval);
  };
}

export function useToday() {
  const day = useSyncExternalStore(subscribeDate, () => localDate(), () => "");
  const today = day ? localDateAtNoon(day) : undefined;
  return { day: day || localDate(), today };
}

export function useTrainingProfile() {
  const { db, defaultProfile } = useTraining();
  const stored = useLiveQuery(async () => (await db.profiles.get("member")) ?? null, [db]);
  return stored ?? defaultProfile;
}
