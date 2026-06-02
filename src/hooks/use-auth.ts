// src/hooks/use-auth.ts
//
// Thin React binding for the local auth store (`src/lib/local-auth.ts`).
// Returns the same `{ user, loading }` shape the rest of the app already
// consumes, so no caller needed to change. While Supabase is disabled this
// always resolves immediately from localStorage; `loading` flips to `false`
// after the initial hydration tick to keep the previous async-friendly UX.

import { useEffect, useState, useSyncExternalStore } from "react";
import { getCurrentUser, subscribeAuth, type LocalUser } from "@/lib/local-auth";

export type { LocalUser as User };

export function useAuth() {
  const user = useSyncExternalStore<LocalUser | null>(subscribeAuth, getCurrentUser, () => null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    // Hydration is synchronous — flip loading off on the next tick to mirror
    // the previous async behaviour and avoid layout flashes.
    const t = setTimeout(() => setLoading(false), 0);
    return () => clearTimeout(t);
  }, []);

  return { user, loading };
}

export default useAuth;
