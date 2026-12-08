import type { Snapshot } from "@cantique/core";
import { useEffect, useState } from "react";
import { bridge } from "./bridge";

export function useSnapshot(): Snapshot | null {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  useEffect(
    () =>
      bridge.subscribe((next) =>
        // On ignore un état plus ancien que celui déjà affiché.
        setSnapshot((prev) => (prev && prev.version > next.version ? prev : next)),
      ),
    [],
  );
  return snapshot;
}
