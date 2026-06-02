// src/lib/local-auth.ts
//
// Local-only authentication layer (no Supabase, no backend). Provides a tiny
// external store with an API surface that matches the shape consumed by the
// rest of the app (`useAuth().user`, `signIn`, `signUp`, `signOut`). Credentials
// are validated against a local allow-list and the session is persisted in
// localStorage so reloads keep the user logged in.
//
// This module exists to support a fully offline / demo mode while we are not
// using Supabase. Swap it back for `@supabase/supabase-js` when the backend is
// available again.

export interface LocalUser {
  id: string;
  email: string;
  /** Mirrors Supabase shape so existing code (`user.user_metadata?.name`) works. */
  user_metadata?: Record<string, unknown>;
  app_metadata?: Record<string, unknown>;
  created_at?: string;
}

export interface AllowedAccount {
  email: string;
  password: string;
  /** Stable id used as `user.id`. */
  id?: string;
}

// ── Allow-list ──────────────────────────────────────────────────────────────
// Add more accounts here as needed. Keep emails lowercase for case-insensitive
// matching; we lowercase the input on sign-in too.
const ALLOWED_ACCOUNTS: AllowedAccount[] = [
  {
    id: "local-manhnv1",
    email: "manhnv1@hblab.vn",
    password: "Nv.manhk68uet",
  },
];

// ── Storage ─────────────────────────────────────────────────────────────────

const STORAGE_KEY = "chemisartry.local-auth.v1";

function hasStorage(): boolean {
  return typeof window !== "undefined" && typeof window.localStorage !== "undefined";
}

function readStored(): LocalUser | null {
  if (!hasStorage()) return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LocalUser> | null;
    if (!parsed || typeof parsed.email !== "string" || typeof parsed.id !== "string") return null;
    return {
      id: parsed.id,
      email: parsed.email,
      user_metadata: parsed.user_metadata ?? {},
      app_metadata: parsed.app_metadata ?? {},
      created_at: parsed.created_at,
    };
  } catch {
    return null;
  }
}

function writeStored(user: LocalUser | null): void {
  if (!hasStorage()) return;
  try {
    if (user) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Storage disabled or quota exceeded — keep in-memory only.
  }
}

// ── External store ──────────────────────────────────────────────────────────

let cachedUser: LocalUser | null | undefined; // undefined = not hydrated yet
const listeners = new Set<() => void>();

function notify(): void {
  for (const cb of listeners) cb();
}

export function getCurrentUser(): LocalUser | null {
  if (cachedUser === undefined) {
    cachedUser = readStored();
  }
  return cachedUser;
}

export function subscribeAuth(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

// ── API ─────────────────────────────────────────────────────────────────────

export class LocalAuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LocalAuthError";
  }
}

function findAccount(email: string, password: string): AllowedAccount | null {
  const e = email.trim().toLowerCase();
  return ALLOWED_ACCOUNTS.find((a) => a.email === e && a.password === password) ?? null;
}

function findAccountByEmail(email: string): AllowedAccount | null {
  const e = email.trim().toLowerCase();
  return ALLOWED_ACCOUNTS.find((a) => a.email === e) ?? null;
}

function toUser(account: AllowedAccount): LocalUser {
  return {
    id: account.id ?? `local-${account.email}`,
    email: account.email,
    user_metadata: {},
    app_metadata: { provider: "local" },
    created_at: new Date().toISOString(),
  };
}

/** Sign in with email + password against the local allow-list. */
export function signIn(email: string, password: string): LocalUser {
  const account = findAccount(email, password);
  if (!account) {
    if (findAccountByEmail(email)) {
      throw new LocalAuthError("Mật khẩu không đúng.");
    }
    throw new LocalAuthError(
      "Email không tồn tại. Tài khoản chỉ được phát cho người dùng được uỷ quyền.",
    );
  }
  const user = toUser(account);
  cachedUser = user;
  writeStored(user);
  notify();
  return user;
}

/**
 * Sign-up is disabled in local mode (we only allow the pre-provisioned
 * accounts). The function is kept so the auth page compiles unchanged.
 */
export function signUp(_email: string, _password: string): never {
  throw new LocalAuthError("Đăng ký đã tạm tắt. Vui lòng đăng nhập bằng tài khoản đã được cấp.");
}

/** Clear the local session. */
export function signOut(): void {
  cachedUser = null;
  writeStored(null);
  notify();
}
