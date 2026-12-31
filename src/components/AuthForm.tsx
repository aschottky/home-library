"use client";

import Link from "next/link";
import { useActionState } from "react";
import { logIn, signUp, type AuthState } from "@/lib/actions";

export default function AuthForm({ mode, next }: { mode: "login" | "signup"; next?: string }) {
  const action = mode === "login" ? logIn : signUp;
  const [state, formAction, pending] = useActionState<AuthState, FormData>(action, {});
  return (
    <form action={formAction} className="card space-y-3">
      {next && <input type="hidden" name="next" value={next} />}
      {mode === "signup" && (
        <label>
          <span className="label">Your name</span>
          <input name="name" className="input" autoComplete="name" />
        </label>
      )}
      <label>
        <span className="label">Email</span>
        <input name="email" type="email" required className="input" autoComplete="email" inputMode="email" />
      </label>
      <label>
        <span className="label">Password</span>
        <input name="password" type="password" required minLength={mode === "signup" ? 8 : 1} className="input" autoComplete={mode === "signup" ? "new-password" : "current-password"} />
      </label>
      {mode === "signup" && (
        <label>
          <span className="label">Invite code</span>
          <input name="invite" required className="input" autoComplete="off" autoCapitalize="off" spellCheck={false} />
        </label>
      )}
      {mode === "signup" && (
        <label>
          <span className="label">Name of your first library</span>
          <input name="library" className="input" placeholder="My library" />
        </label>
      )}
      {state.error && <p className="text-sm text-red-600">{state.error}</p>}
      <button className="btn btn-primary w-full" disabled={pending}>
        {pending ? "…" : mode === "login" ? "Sign in" : "Create account"}
      </button>
      <p className="text-center text-sm text-muted">
        {mode === "login" ? (
          <>
            No account yet? <Link href="/signup" className="underline">Sign up</Link>
          </>
        ) : (
          <>
            Already have an account? <Link href="/login" className="underline">Sign in</Link>
          </>
        )}
      </p>
    </form>
  );
}
