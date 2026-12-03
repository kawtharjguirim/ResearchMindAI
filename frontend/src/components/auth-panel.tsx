import type { ReactNode } from "react";
import { ChatAnime } from "./auth-chat";
import { Icon } from "./icons";
import { Logo, LogoMark } from "./logo";
import { ThemeButton } from "./theme";

export function AuthLayout({ children, aside }: { children: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid min-h-screen bg-white dark:bg-dark-primary lg:grid-cols-2">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <div className="flex items-center justify-between">
          <Logo href="/" />
          <ThemeButton />
        </div>
        {children}
      </div>
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-[#7A5AF8] to-[#B5B1FF] lg:flex lg:flex-col lg:items-center lg:justify-center lg:px-12">
        <div className="float-a absolute -right-24 -top-24 size-80 rounded-full bg-white/10" />
        <div className="float-b absolute -bottom-32 -left-20 size-96 rounded-full bg-[#FF58D5]/20 blur-3xl" />
        <div className="float-c absolute left-1/3 top-1/4 size-40 rounded-full bg-white/5 blur-2xl" />
        {aside}
      </div>
    </div>
  );
}

// Pastilles des types de source qui flottent autour de la démonstration (décor).
const PASTILLES = [
  "float-a absolute left-4 top-10 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur",
  "float-b absolute right-6 top-20 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur",
  "float-c absolute bottom-40 left-8 rounded-full bg-white/20 px-3 py-1 text-xs font-medium text-white backdrop-blur",
];

export function SignInAside() {
  return (
    <div className="relative flex w-full flex-col items-center">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {["PDF", "Video", "Web"].map((texte, i) => (
          <span key={texte} className={PASTILLES[i]}>
            {texte}
          </span>
        ))}
      </div>
      <ChatAnime />
      <p className="fade-cell mt-12 max-w-[420px] text-center text-2xl font-semibold leading-snug text-white" style={{ animationDelay: "250ms" }}>
        Centralize your sources, get evidence-backed answers.
      </p>
    </div>
  );
}

export function SignUpAside() {
  const steps = [
    ["Create a project", "Give it a title and a research question."],
    ["Import your sources", "PDFs, web pages, figures, videos, notes."],
    ["Ask your questions", "Every answer cites its source."],
  ];
  return (
    <div className="relative w-full max-w-[420px]">
      <p className="text-2xl font-semibold leading-snug text-white">Your first project in three steps</p>
      <ol className="mt-8 space-y-4">
        {steps.map(([a, b], i) => (
          <li key={a} className="flex gap-4 rounded-2xl bg-white/15 p-4 backdrop-blur">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-sm font-bold text-primary-600">{i + 1}</span>
            <div>
              <p className="font-semibold text-white">{a}</p>
              <p className="mt-0.5 text-sm text-white/80">{b}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function SetupNotice() {
  return (
    <div className="mt-6 flex gap-2 rounded-2xl bg-[#FFFAEB] px-4 py-3 text-sm text-[#B54708] dark:bg-[#F79009]/10 dark:text-[#FEC84B]">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
      <span>
        Supabase is not configured. Copy <code>.env.example</code> to <code>.env.local</code>, add your project URL and anon key, then restart <code>npm run dev</code>.
      </span>
    </div>
  );
}

export function FormError({ message }: { message: string }) {
  return (
    <p role="alert" className="flex items-start gap-2 rounded-2xl bg-error-50 px-4 py-3 text-sm text-error-600 dark:bg-error-500/15 dark:text-[#FDA29B]">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
      {message}
    </p>
  );
}
