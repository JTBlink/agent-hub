import { useCallback, useState, type ReactNode } from "react";
import { HerdrSessionContext } from "../hooks/herdrSessionContext";
import { useHerdrSnapshot } from "../hooks/useHerdrSnapshot";

/** The sidebar and project menu share one session selection and snapshot poll. */
export function HerdrSessionProvider({ children }: { children: ReactNode }) {
  const [observers, setObservers] = useState(0);
  const observe = useCallback(() => {
    setObservers((count) => count + 1);
    return () => setObservers((count) => count - 1);
  }, []);
  const source = useHerdrSnapshot(observers > 0);
  return (
    <HerdrSessionContext.Provider value={{ source, observe }}>
      {children}
    </HerdrSessionContext.Provider>
  );
}
