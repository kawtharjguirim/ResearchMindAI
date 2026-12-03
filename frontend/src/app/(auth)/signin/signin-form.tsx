"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import type { Provider } from "@supabase/supabase-js";
import { FormError, SetupNotice } from "@/components/auth-panel";
import { GithubIcon, GoogleIcon, Icon, LinkedinIcon, type IconName } from "@/components/icons";
import { useToast } from "@/components/toast";
import { friendlyAuthError, signInWithProvider } from "@/lib/oauth";
import { getSupabase, isSupabaseConfigured } from "@/lib/supabase/client";

const social =
  "group flex min-h-12 w-full items-center justify-center gap-3 rounded-full bg-gray-100 px-6 py-2.5 text-sm font-medium text-gray-700 transition-all duration-300 hover:-translate-y-0.5 hover:bg-gray-200 hover:text-gray-800 hover:shadow-md active:scale-[0.98] disabled:opacity-60 disabled:hover:translate-y-0 dark:bg-white/5 dark:text-gray-300 dark:hover:bg-white/10 dark:hover:text-white/90";

const champ =
  "h-12 w-full rounded-full border border-gray-300 bg-transparent pl-11 text-sm text-gray-800 shadow-theme-xs transition-all duration-300 placeholder:text-gray-400 focus:border-primary-300 focus:outline-0 focus:ring-3 focus:ring-primary-300/20 dark:border-gray-700 dark:text-white/90 dark:placeholder:text-white/30";

const EMAIL_VALIDE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Champ avec son libellé et une icône à gauche : le contour s'illumine quand on écrit dedans.
function Champ({ id, label, icone, action, children }: { id: string; label: string; icone: IconName; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="group">
      <div className="mb-1.5 flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-gray-700 transition-colors duration-300 group-focus-within:text-primary-600 dark:text-gray-300">
          {label}
        </label>
        {action}
      </div>
      <div className="relative rounded-full transition-shadow duration-300 group-focus-within:shadow-lg group-focus-within:shadow-primary-500/15">
        <span aria-hidden className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 transition-colors duration-300 group-focus-within:text-primary-500">
          <Icon name={icone} className="size-4" />
        </span>
        {children}
      </div>
    </div>
  );
}

export function SignInForm() {
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  const next = params.get("next") || "/projects";
  const configured = isSupabaseConfigured();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPwd, setShowPwd] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  const [loading, setLoading] = useState(false);
  const [termine, setTermine] = useState(false);
  const [error, setError] = useState(params.get("error") ? "Sign-in failed or the link has expired. Please try again." : "");

  const emailValide = EMAIL_VALIDE.test(email);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const { error } = await getSupabase().auth.signInWithPassword({ email, password });
    setLoading(false);
    if (error) return setError(friendlyAuthError(error.message));
    // Petit temps d'affichage de la confirmation, puis on entre dans l'application.
    setTermine(true);
    window.setTimeout(() => {
      router.replace(next);
      router.refresh();
    }, 700);
  }

  async function oauth(provider: Provider) {
    setError("");
    try {
      await signInWithProvider(provider, next);
    } catch (err) {
      setError(friendlyAuthError((err as Error).message));
    }
  }

  async function forgotPassword() {
    if (!email) return setError("Enter your email above, then click “Forgot password?” again.");
    const { error } = await getSupabase().auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/projects`,
    });
    if (error) return setError(friendlyAuthError(error.message));
    toast("A reset link has been sent to your email");
  }

  return (
    <div className="relative mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center py-10">
      {/* Halo décoratif derrière le formulaire. */}
      <div aria-hidden className="float-b pointer-events-none absolute -right-16 -top-10 size-64 rounded-full bg-primary-100/70 blur-3xl dark:bg-primary-500/10" />

      <div className="relative">
        <h1 className="fade-cell shimmer-text text-3xl font-bold" style={{ animationDelay: "0ms" }}>
          Welcome back
        </h1>
        <p className="fade-cell mt-2 text-gray-500 dark:text-gray-400" style={{ animationDelay: "120ms" }}>
          Sign in to get back to your research projects
        </p>
        {!configured && <SetupNotice />}

        <div className="fade-cell mt-8 space-y-3" style={{ animationDelay: "200ms" }}>
          <button type="button" disabled={!configured} onClick={() => oauth("google")} className={social}>
            <span className="transition-transform duration-300 group-hover:scale-110">
              <GoogleIcon />
            </span>
            Continue with Google
          </button>
          <button type="button" disabled={!configured} onClick={() => oauth("github")} className={social}>
            <span className="transition-transform duration-300 group-hover:scale-110">
              <GithubIcon />
            </span>
            Continue with GitHub
          </button>
          <button type="button" disabled={!configured} onClick={() => oauth("linkedin_oidc")} className={social}>
            <span className="transition-transform duration-300 group-hover:scale-110">
              <LinkedinIcon />
            </span>
            Continue with LinkedIn
          </button>
        </div>

        <div className="relative py-5">
          <div className="absolute inset-0 flex items-center">
            <div className="auth-line w-full border-t border-gray-200 dark:border-gray-800" style={{ animationDelay: "320ms" }} />
          </div>
          <div className="relative flex justify-center text-sm">
            <span className="bg-white px-4 text-gray-400 dark:bg-dark-primary">or</span>
          </div>
        </div>

        <form onSubmit={onSubmit} className="fade-cell grid gap-5" style={{ animationDelay: "380ms" }}>
          {/* Le message d'erreur tremble à chaque nouvelle erreur. */}
          {error && (
            <div key={error} className="auth-shake">
              <FormError message={error} />
            </div>
          )}

          <Champ id="email" label="Email" icone="mail">
            <input
              id="email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@university.edu"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={`${champ} pr-12`}
            />
            {emailValide && (
              <span aria-hidden className="pop-in pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-success-500">
                <Icon name="check" className="size-4" />
              </span>
            )}
          </Champ>

          <div>
            <Champ
              id="password"
              label="Password"
              icone="lock"
              action={
                <button type="button" onClick={forgotPassword} disabled={!configured} className="auth-link text-sm font-medium text-primary-500 hover:text-primary-600">
                  Forgot password?
                </button>
              }
            >
              <input
                id="password"
                type={showPwd ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="Your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                onKeyUp={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                onKeyDown={(e) => setCapsLock(e.getModifierState("CapsLock"))}
                className={`${champ} pr-12`}
              />
              <button
                type="button"
                onClick={() => setShowPwd((s) => !s)}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-gray-400 transition-all duration-300 hover:scale-110 hover:text-primary-500"
                aria-label={showPwd ? "Hide password" : "Show password"}
              >
                <span key={showPwd ? "off" : "on"} className="pop-in inline-flex">
                  <Icon name={showPwd ? "eyeOff" : "eye"} />
                </span>
              </button>
            </Champ>
            {capsLock && <p className="fade-cell mt-1.5 text-xs text-amber-600 dark:text-amber-300">Caps Lock is on.</p>}
          </div>

          <button
            type="submit"
            disabled={loading || termine || !configured}
            className="gradient-btn btn-shine group flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-medium disabled:opacity-70"
          >
            {termine ? (
              <>
                <Icon name="check" className="pop-in size-5" />
                Signed in
              </>
            ) : loading ? (
              <>
                <Icon name="refresh" className="size-4 animate-spin" />
                Signing in…
              </>
            ) : (
              <>
                Sign in
                <Icon name="arrowLeft" className="size-4 rotate-180 transition-transform duration-300 group-hover:translate-x-1" />
              </>
            )}
          </button>
        </form>

        <p className="fade-cell mt-6 text-sm text-gray-600 dark:text-gray-400" style={{ animationDelay: "460ms" }}>
          Don&apos;t have an account yet?{" "}
          <Link href="/signup" className="auth-link font-semibold text-primary-500 hover:text-primary-600">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
