"use client";

import { useActionState } from "react";
import { signIn, type LoginState } from "./actions";

export default function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(signIn, { error: null, email: "" });
  return (
    <form action={action} className="flex flex-col gap-5">
      <label className="flex flex-col gap-2 text-lg font-semibold">
        Email
        <input
          name="email"
          type="email"
          autoComplete="username"
          defaultValue={state.email}
          required
          className="h-14 rounded-xl border-2 border-stone-400 px-4 text-xl font-normal focus:border-green-700 focus:outline-none"
        />
      </label>
      <label className="flex flex-col gap-2 text-lg font-semibold">
        Password
        <input
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="h-14 rounded-xl border-2 border-stone-400 px-4 text-xl font-normal focus:border-green-700 focus:outline-none"
        />
      </label>
      {state.error && (
        <p role="alert" className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-lg text-red-900">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="h-14 rounded-xl bg-green-800 text-xl font-bold text-white hover:bg-green-900 disabled:opacity-60"
      >
        {pending ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
