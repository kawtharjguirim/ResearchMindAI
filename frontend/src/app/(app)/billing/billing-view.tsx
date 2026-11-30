"use client";

// Plan & billing: the current plan, the plans to choose from, and the Stripe pages to pay or manage them.
import { useCallback, useEffect, useState } from "react";
import { PLANS, type Plan } from "@/components/landing/data";
import { Icon } from "@/components/icons";
import { Badge, btnSecondary, card } from "@/components/ui";
import { billingApi, type BillingStatus, type Interval, type PaidPlan } from "@/lib/billing";

const STATUS_LABEL: Record<string, string> = {
  free: "Free",
  active: "Active",
  trialing: "Trial",
  past_due: "Payment late",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  incomplete_expired: "Expired",
};

type PlanKey = "student" | PaidPlan | "institution";
const keyOf = (plan: Plan) => plan.name.toLowerCase() as PlanKey;

export function BillingView() {
  const [status, setStatus] = useState<BillingStatus | null>(null);
  const [period, setPeriod] = useState<Interval>("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      setStatus(await billingApi.me());
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    const flag = new URLSearchParams(window.location.search).get("checkout");
    if (flag === "success") setNotice("Payment received. Your plan updates in a few seconds.");
    if (flag === "cancel") setNotice("Payment cancelled. Nothing was charged.");
    load();
    // Stripe confirms the payment through a webhook, which can arrive a moment after the redirect.
    const retry = flag === "success" ? window.setTimeout(load, 3000) : undefined;
    return () => {
      if (retry) window.clearTimeout(retry);
    };
  }, [load]);

  async function choose(plan: PaidPlan) {
    setBusy(plan);
    setError("");
    try {
      const { url } = await billingApi.checkout(plan, period);
      window.location.assign(url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  async function manage() {
    setBusy("portal");
    setError("");
    try {
      const { url } = await billingApi.portal();
      window.location.assign(url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(null);
    }
  }

  const current = status?.plan ?? "student";
  const renews = status?.current_period_end ? new Date(status.current_period_end).toLocaleDateString() : null;

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
        Plan & billing
      </h1>
      <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Choose the plan that fits your research. Payments are handled by Stripe.</p>

      {notice && <div className={`${card} mt-6 p-4 text-sm text-gray-700 dark:text-gray-200`}>{notice}</div>}
      {error && <p className="mt-6 text-sm text-error-500">{error}</p>}

      <div className={`${card} mt-6 flex flex-wrap items-center justify-between gap-4 p-6`}>
        <div>
          <p className="text-sm text-gray-500 dark:text-gray-400">Current plan</p>
          <p className="mt-1 text-xl font-semibold capitalize text-gray-800 dark:text-white/90">{current}</p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            <Badge tone="violet">{STATUS_LABEL[status?.status ?? "free"] ?? status?.status}</Badge>
            {renews && <span>Renews on {renews}</span>}
          </div>
        </div>
        {status?.can_manage && (
          <button type="button" onClick={manage} disabled={busy !== null} className={btnSecondary}>
            Manage subscription
          </button>
        )}
      </div>

      {status && !status.enabled && (
        <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">Online payment is not available yet.</p>
      )}

      <div className="mt-8 flex justify-center">
        <div className="inline-flex items-center gap-1 rounded-full bg-gray-100 p-1.5 dark:bg-white/5">
          {(["monthly", "yearly"] as Interval[]).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={`h-10 rounded-full px-5 text-sm font-medium transition ${
                period === p ? "bg-white text-gray-800 shadow-theme-xs dark:bg-white/15 dark:text-white" : "text-gray-500 dark:text-gray-400"
              }`}
            >
              {p === "monthly" ? "Monthly" : "Yearly"}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-8 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
        {PLANS.map((plan) => (
          <PlanCard
            key={plan.name}
            plan={plan}
            period={period}
            current={current}
            enabled={status?.enabled ?? false}
            busy={busy}
            onChoose={choose}
          />
        ))}
      </div>
    </div>
  );
}

function PlanCard({
  plan,
  period,
  current,
  enabled,
  busy,
  onChoose,
}: {
  plan: Plan;
  period: Interval;
  current: string;
  enabled: boolean;
  busy: string | null;
  onChoose: (plan: PaidPlan) => void;
}) {
  const key = keyOf(plan);
  const value = period === "yearly" ? plan.yearly : plan.monthly;
  const isCurrent = key === current;

  let action: React.ReactNode;
  if (key === "institution") {
    action = (
      <a href="/#contact" className={`${btnSecondary} mt-5 w-full`}>
        Contact us
      </a>
    );
  } else if (key === "student") {
    action = (
      <button type="button" disabled className={`${btnSecondary} mt-5 w-full`}>
        {isCurrent ? "Current plan" : "Free"}
      </button>
    );
  } else if (isCurrent) {
    action = (
      <button type="button" disabled className={`${btnSecondary} mt-5 w-full`}>
        Current plan
      </button>
    );
  } else {
    const paid = key as PaidPlan;
    action = (
      <button
        type="button"
        onClick={() => onChoose(paid)}
        disabled={!enabled || busy !== null}
        className="gradient-btn mt-5 inline-flex min-h-12 w-full items-center justify-center rounded-full px-5 text-sm font-semibold disabled:opacity-60"
      >
        {busy === paid ? "Redirecting…" : enabled ? `Choose ${plan.name}` : "Unavailable"}
      </button>
    );
  }

  return (
    <div className={`${card} flex flex-col p-6 ${plan.popular ? "ring-2 ring-primary-400" : ""}`}>
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-gray-800 dark:text-white/90">{plan.name}</h2>
        {plan.popular && <Badge tone="violet">Popular</Badge>}
      </div>
      <p className="mt-4 text-3xl font-bold text-gray-800 dark:text-white/90">
        {value === null ? "Custom" : `€${value}`}
        {value !== null && value > 0 && (
          <span className="ml-1 text-sm font-normal text-gray-500">{period === "yearly" ? "/ year" : "/ month"}</span>
        )}
      </p>
      <p className="mt-3 min-h-[40px] text-sm text-gray-500 dark:text-gray-400">{plan.description}</p>
      {action}
      <ul className="mt-6 space-y-3">
        {plan.features.map((f) => (
          <li key={f} className="flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300">
            <span className="mt-0.5 text-gray-400">
              <Icon name="check" className="size-4" />
            </span>
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}
