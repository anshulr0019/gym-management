"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { defaultTrainingProfile, TrainingDB, type TrainingProfile } from "./db";

type WorkspaceContextValue = {
  db: TrainingDB;
  notify: (message: string) => void;
  defaultProfile: TrainingProfile;
};

const dbCache = new Map<string, TrainingDB>();

function getTrainingDb(userId: string) {
  const name = `kd-fitness-training-${userId}`;
  let instance = dbCache.get(name);
  if (!instance) {
    instance = new TrainingDB(name);
    dbCache.set(name, instance);
  }
  return instance;
}

const defaultDb = getTrainingDb("default");
const TrainingContext = createContext<WorkspaceContextValue>({
  db: defaultDb,
  notify: () => {},
  defaultProfile: defaultTrainingProfile,
});

function goalFromProfile(text: string): TrainingProfile["goal"] {
  const lower = text.toLowerCase();
  if (/fat|cut|lean|lose|weight/.test(lower)) return "Lose fat";
  if (/muscle|hypertrophy|bulk|size|mass/.test(lower)) return "Build muscle";
  if (/active|fitness|health|endurance/.test(lower)) return "Stay active";
  return "Strength";
}

export function TrainingWorkspace({
  userId,
  trainingGoal = "",
  children,
}: {
  userId: string;
  trainingGoal?: string;
  children: ReactNode;
}) {
  const db = useMemo(() => getTrainingDb(userId), [userId]);
  const [notice, setNotice] = useState("");
  const defaultProfile = useMemo<TrainingProfile>(
    () => ({ ...defaultTrainingProfile, goal: goalFromProfile(trainingGoal) }),
    [trainingGoal],
  );

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 4200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  const notify = useCallback((message: string) => {
    setNotice(message);
  }, []);

  const value = useMemo(() => ({ db, notify, defaultProfile }), [db, notify, defaultProfile]);

  return (
    <TrainingContext.Provider value={value}>
      {children}
      {notice && (
        <div className="training-toast toast" role="status">
          <span>{notice}</span>
          <button type="button" className="icon-button" aria-label="Dismiss notification" onClick={() => setNotice("")}>
            <X size={16} />
          </button>
        </div>
      )}
    </TrainingContext.Provider>
  );
}

export const useTraining = () => useContext(TrainingContext);
export const useDatabase = () => useContext(TrainingContext).db;
