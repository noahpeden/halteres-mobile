import AsyncStorage from "@react-native-async-storage/async-storage";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { UnitSystem } from "../../lib/measurements";

const KEY = "halteres.unitSystem.v1";
type Phase = "loading" | "ready" | "error";
type Issue = "load" | "save" | null;
type UnitContextValue = {
  system: UnitSystem | null;
  phase: Phase;
  issue: Issue;
  saving: boolean;
  reload: () => Promise<void>;
  setSystem: (next: UnitSystem) => Promise<boolean>;
};

// Serialize storage operations across provider remounts.
let storageQueue: Promise<void> = Promise.resolve();
function ordered<T>(operation: () => Promise<T>): Promise<T> {
  const result = storageQueue.then(operation);
  storageQueue = result.then(() => undefined, () => undefined);
  return result;
}

const UnitContext = createContext<UnitContextValue | null>(null);

export function UnitSystemProvider({ children }: { children: ReactNode }) {
  const [system, setSystemValue] = useState<UnitSystem | null>(null);
  const [phase, setPhase] = useState<Phase>("loading");
  const [issue, setIssue] = useState<Issue>(null);
  const [saving, setSaving] = useState(false);
  const phaseRef = useRef<Phase>("loading");
  const mounted = useRef(false);
  const epoch = useRef(0);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    if (!mounted.current || busy.current) return;
    const generation = ++epoch.current;
    phaseRef.current = "loading";
    setPhase("loading");
    setIssue(null);
    try {
      const stored = await ordered(() => AsyncStorage.getItem(KEY));
      if (!mounted.current || generation !== epoch.current) return;
      if (stored !== null && stored !== "metric" && stored !== "imperial") throw new Error("Invalid unit preference");
      setSystemValue(stored ?? "imperial");
      phaseRef.current = "ready";
      setPhase("ready");
    } catch {
      if (!mounted.current || generation !== epoch.current) return;
      setSystemValue(null);
      phaseRef.current = "error";
      setPhase("error");
      setIssue("load");
    }
  }, []);

  const setSystem = useCallback(async (next: UnitSystem): Promise<boolean> => {
    if (!mounted.current || busy.current || phaseRef.current === "loading") return false;
    if (next !== "metric" && next !== "imperial") return false;
    busy.current = true;
    const generation = ++epoch.current;
    setSaving(true);
    setIssue(null);
    try {
      await ordered(() => AsyncStorage.setItem(KEY, next));
      if (mounted.current && generation === epoch.current) {
        setSystemValue(next);
        phaseRef.current = "ready";
        setPhase("ready");
      }
      return true;
    } catch {
      if (mounted.current && generation === epoch.current) {
        setSystemValue(null);
        phaseRef.current = "error";
        setPhase("error");
        setIssue("save");
      }
      return false;
    } finally {
      busy.current = false;
      if (mounted.current) {
        setSaving(false);
        if (generation !== epoch.current) void reload();
      }
    }
  }, [reload]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
      epoch.current += 1;
    };
  }, [reload]);

  return <UnitContext.Provider value={{ system: phase === "ready" ? system : null, phase, issue, saving, reload, setSystem }}>{children}</UnitContext.Provider>;
}

export function useUnitSystem(): UnitContextValue {
  const value = useContext(UnitContext);
  if (!value) throw new Error("useUnitSystem must be used within UnitSystemProvider");
  return value;
}
