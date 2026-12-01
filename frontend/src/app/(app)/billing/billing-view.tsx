"use client";

// Plan & billing: current plan and renewal, plan switcher, usage, and the full payment history.
import { useCallback, useEffect, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { PLANS, type Plan } from "@/components/landing/data";
import { CountUp, Montant, formatMoney } from "@/components/animated-amount";
import { Icon, type IconName } from "@/components/icons";
import { Badge, btnSecondary, card } from "@/components/ui";
import { api } from "@/lib/api";
import { billingApi, notifyBillingChanged, type Interval, type Invoice, type Overview, type PaidPlan } from "@/lib/billing";

const STATUS_LABEL: Record<string, string> = {
  free: "Free",
  active: "Active",
  trialing: "Trial",
  past_due: "Payment late",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  incomplete_expired: "Expired",
};

// Invoice status -> label and colours.
const INVOICE_LABEL: Record<string, [string, string]> = {
  paid: ["Paid", "bg-success-50 text-success-600 dark:bg-success-600/15 dark:text-[#6CE9A6]"],
  open: ["Awaiting payment", "bg-[#FFFAEB] text-[#B54708] dark:bg-[#F79009]/15 dark:text-[#FEC84B]"],
  uncollectible: ["Failed", "bg-error-50 text-error-600 dark:bg-error-500/15 dark:text-[#FDA29B]"],
  void: ["Void", "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"],
  draft: ["Draft", "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"],
};

type Filter = "all" | "paid" | "open" | "failed";
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["paid", "Paid"],
  ["open", "Awaiting"],
  ["failed", "Failed"],
];

type PlanKey = "student" | PaidPlan | "institution";
const keyOf = (plan: Plan) => plan.name.toLowerCase() as PlanKey;

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "—";

// Light that follows the pointer over a plan card (CSS `.spot` in globals.css).
function spotlight(e: MouseEvent<HTMLDivElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--mx", `${e.clientX - r.left}px`);
  e.currentTarget.style.setProperty("--my", `${e.clientY - r.top}px`);
}

export function BillingView() {
  const [data, setData] = useState<Overview | null>(null);
  const [projects, setProjects] = useState<number | null>(null);
  const [period, setPeriod] = useState<Interval>("monthly");
  const [filter, setFilter] = useState<Filter>("all");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [bar, setBar] = useState(0);

  const load = useCallback(async () => {
    try {
      setData(await billingApi.overview());
      setError("");
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  // Start: load the status, the projects count, and follow a Stripe return.
  useEffect(() => {
    api.listProjects().then((p) => setProjects(p.length)).catch(() => setProjects(null));
    const flag = new URLSearchParams(window.location.search).get("checkout");
    load();
    if (flag === "cancel") setNotice("Payment cancelled. Nothing was charged.");
    if (flag !== "success") return;

    // Stripe confirms the payment through the webhook, which can arrive a few seconds after the redirect:
    // the plan is read again every 2 seconds, for up to 40 seconds.
    setNotice("Payment received. Waiting for Stripe to confirm your new plan…");
    let tries = 0;
    const timer = window.setInterval(async () => {
      tries += 1;
      try {
        const me = await billingApi.me();
        if (me.plan !== "student") {
          window.clearInterval(timer);
          setNotice("Your plan is up to date.");
          notifyBillingChanged();
          load();
        } else if (tries >= 20) {
          window.clearInterval(timer);
          setNotice("Stripe has not confirmed the change yet. Refresh this page in a moment.");
        }
      } catch (err) {
        window.clearInterval(timer);
        setError((err as Error).message);
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [load]);

  // Coming back from the Stripe portal (another tab) refreshes the page.
  useEffect(() => {
    const onFocus = () => load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const progress = useMemo(() => {
    if (!data?.current_period_start || !data.current_period_end) return 0;
    const start = Date.parse(data.current_period_start);
    const end = Date.parse(data.current_period_end);
    return Math.min(100, Math.max(0, ((Date.now() - start) / (end - start)) * 100));
  }, [data]);
  // The bar starts empty and grows to its value, so the change is visible.
  useEffect(() => setBar(progress), [progress]);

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

  async function copyNumber(inv: Invoice) {
    if (!inv.number) return;
    try {
      await navigator.clipboard.writeText(inv.number);
      setCopied(inv.id);
      window.setTimeout(() => setCopied(null), 1600);
    } catch {
      setError("Could not copy the invoice number.");
    }
  }

  const current = data?.plan ?? "student";
  const paid = current !== "student";
  const upcoming = data?.upcoming ?? null;
  const invoices = data?.invoices ?? [];
  const counts: Record<Filter, number> = {
    all: invoices.length,
    paid: invoices.filter((i) => i.status === "paid").length,
    open: invoices.filter((i) => i.status === "open").length,
    failed: invoices.filter((i) => i.status === "uncollectible").length,
  };
  const shown = invoices.filter(
    (i) =>
      filter === "all" ||
      (filter === "paid" && i.status === "paid") ||
      (filter === "open" && i.status === "open") ||
      (filter === "failed" && i.status === "uncollectible"),
  );

  return (
    <div className="mx-auto max-w-[1200px] px-5 py-8 sm:px-8">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="bg-gradient-to-r from-primary-600 via-violet-500 to-fuchsia-500 bg-clip-text text-3xl font-bold text-transparent dark:from-primary-300 dark:via-violet-300 dark:to-fuchsia-300">
            Plan & billing
          </h1>
          <p className="mt-2 text-sm text-gray-500 dark:text-gray-400">Your plan, your renewal and every payment. Payments are handled by Stripe.</p>
        </div>
        {data?.can_manage && (
          <button
            type="button"
            onClick={manage}
            disabled={busy !== null}
            className="gradient-btn btn-shine inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-60"
          >
            <Icon name="link" className="size-4" />
            {busy === "portal" ? "Opening…" : "Manage in Stripe"}
          </button>
        )}
      </div>

      {notice && (
        <div className={`${card} pop-in mt-6 flex items-center gap-3 p-4 text-sm text-gray-700 dark:text-gray-200`}>
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-success-50 text-success-600 dark:bg-success-600/15">
            <Icon name="check" className="size-4" />
          </span>
          {notice}
        </div>
      )}
      {error && <p className="mt-6 text-sm text-error-500">{error}</p>}

      {/* Current plan and usage */}
      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        <div className={`${card} relative overflow-hidden p-7 lg:col-span-2`}>
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-16 size-64 rounded-full bg-gradient-to-br from-primary-200 to-fuchsia-200 opacity-40 blur-3xl dark:from-primary-500/30 dark:to-fuchsia-500/20" />
          <p className="relative text-sm text-gray-500 dark:text-gray-400">Current plan</p>
          <div className="relative mt-2 flex flex-wrap items-center gap-3">
            <p className="text-4xl font-bold capitalize text-gray-800 dark:text-white/90">{current}</p>
            <StatusPill status={data?.status ?? "free"} />
            {data?.interval && <Badge tone="violet">{data.interval === "yearly" ? "Yearly" : "Monthly"}</Badge>}
          </div>

          <div className="relative mt-6">
            <div className="flex justify-between gap-4 text-xs text-gray-500 dark:text-gray-400">
              <span>{data?.current_period_start ? `Started ${shortDate(data.current_period_start)}` : "No active period"}</span>
              {data?.current_period_end && (
                <span>
                  {data.cancel_at_period_end ? "Ends on" : "Renews on"} {shortDate(data.current_period_end)}
                </span>
              )}
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-primary-500 via-violet-500 to-fuchsia-500 transition-[width] duration-1000 ease-out"
                style={{ width: `${bar}%` }}
              />
            </div>
          </div>

          {data?.cancel_at_period_end && (
            <p className="relative mt-5 text-sm text-[#B54708] dark:text-[#FEC84B]">
              Your subscription ends at the close of this period. You keep access until then.
            </p>
          )}
          {upcoming && !data?.cancel_at_period_end && (
            <p className="relative mt-5 text-sm text-gray-500 dark:text-gray-400">
              Next payment:{" "}
              <span className="font-semibold text-gray-800 dark:text-white/90">
                <CountUp value={upcoming.amount} format={(n) => formatMoney(n, upcoming.currency)} />
              </span>
            </p>
          )}
          {!paid && <p className="relative mt-5 text-sm text-gray-500 dark:text-gray-400">You are on the free plan. Upgrade below whenever your research grows.</p>}
        </div>

        <div className={`${card} grid content-center gap-6 p-6`}>
          <Stat icon="folder" label="Projects" value={projects} />
          <Stat icon="check" label="Payments received" value={counts.paid} />
          <Stat icon="shield" label="Billing account" value={data?.can_manage ? "Linked to Stripe" : "Not yet created"} />
        </div>
      </div>

      {/* Plans */}
      <section className="mt-14">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-gray-800 dark:text-white/90">Plans</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Yearly billing saves 20%.</p>
          </div>
          <PeriodSwitch period={period} onChange={setPeriod} />
        </div>
        <div className="mt-6 grid gap-5 md:grid-cols-2 xl:grid-cols-4">
          {PLANS.map((plan) => (
            <PlanCard
              key={plan.name}
              plan={plan}
              period={period}
              current={current}
              paid={paid}
              enabled={data?.enabled ?? false}
              busy={busy}
              onChoose={choose}
              onManage={manage}
            />
          ))}
        </div>
      </section>

      {/* Payment history */}
      <section className="mt-14">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-xl font-semibold text-gray-800 dark:text-white/90">Payment history</h2>
            <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">Every invoice from Stripe, with its receipt.</p>
          </div>
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filter invoices">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={filter === key}
                onClick={() => setFilter(key)}
                className={`inline-flex h-9 items-center gap-2 rounded-full px-4 text-sm font-medium transition duration-200 ${
                  filter === key
                    ? "bg-gray-900 text-white dark:bg-white dark:text-gray-900"
                    : "border border-gray-200 bg-white text-gray-600 hover:-translate-y-0.5 hover:border-primary-300 dark:border-white/10 dark:bg-white/5 dark:text-gray-300"
                }`}
              >
                {label}
                <span className="rounded-full bg-black/5 px-1.5 text-xs dark:bg-white/10">{counts[key]}</span>
              </button>
            ))}
          </div>
        </div>

        <div className={`${card} mt-6 overflow-hidden`}>
          {data === null && !error ? (
            <div className="h-40 animate-pulse bg-gray-50 dark:bg-white/5" />
          ) : shown.length === 0 ? (
            <EmptyInvoices hasAny={invoices.length > 0} />
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-white/10">
              {shown.map((inv, i) => (
                <InvoiceRow key={inv.id} inv={inv} index={i} copied={copied === inv.id} onCopy={() => copyNumber(inv)} />
              ))}
            </ul>
          )}
        </div>
      </section>

      <p className="mt-12 text-center text-xs text-gray-400">Payments are processed by Stripe. Card details never reach ResearchMind.</p>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const active = status === "active" || status === "trialing";
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 dark:bg-white/10 dark:text-gray-200">
      <span className={`size-1.5 rounded-full ${active ? "animate-pulse bg-success-600" : "bg-gray-400"}`} />
      {STATUS_LABEL[status] ?? status}
    </span>
  );
}

function Stat({ icon, label, value }: { icon: IconName; label: string; value: number | string | null }) {
  return (
    <div className="flex items-center gap-4">
      <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-primary-500 to-violet-500 text-white shadow-md shadow-primary-500/25">
        <Icon name={icon} className="size-5" />
      </span>
      <div>
        <p className="text-xl font-semibold text-gray-800 dark:text-white/90">
          {typeof value === "number" ? <CountUp value={value} /> : (value ?? "—")}
        </p>
        <p className="text-sm text-gray-500 dark:text-gray-400">{label}</p>
      </div>
    </div>
  );
}

function PeriodSwitch({ period, onChange }: { period: Interval; onChange: (p: Interval) => void }) {
  return (
    <div className="relative inline-flex rounded-full bg-gray-100 p-1.5 dark:bg-white/5" role="group" aria-label="Billing period">
      <span
        aria-hidden
        className={`absolute inset-y-1.5 left-1.5 w-[120px] rounded-full bg-white shadow-theme-xs transition-transform duration-300 ease-out dark:bg-white/15 ${
          period === "yearly" ? "translate-x-[120px]" : ""
        }`}
      />
      {(["monthly", "yearly"] as Interval[]).map((p) => (
        <button
          key={p}
          type="button"
          aria-pressed={period === p}
          onClick={() => onChange(p)}
          className={`relative z-10 inline-flex h-10 w-[120px] items-center justify-center gap-1.5 rounded-full text-sm font-medium transition ${
            period === p ? "text-gray-800 dark:text-white" : "text-gray-500 dark:text-gray-400"
          }`}
        >
          {p === "monthly" ? "Monthly" : "Yearly"}
          {p === "yearly" && (
            <span className="rounded-full bg-primary-50 px-1.5 text-xs font-semibold text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">−20%</span>
          )}
        </button>
      ))}
    </div>
  );
}

function PlanCard({
  plan,
  period,
  current,
  paid,
  enabled,
  busy,
  onChoose,
  onManage,
}: {
  plan: Plan;
  period: Interval;
  current: string;
  paid: boolean;
  enabled: boolean;
  busy: string | null;
  onChoose: (plan: PaidPlan) => void;
  onManage: () => void;
}) {
  const key = keyOf(plan);
  const value = period === "yearly" ? plan.yearly : plan.monthly;
  const isCurrent = key === current;

  let action: ReactNode;
  if (key === "institution") {
    action = (
      <a href="/#contact" className={`${btnSecondary} mt-6 w-full justify-center`}>
        Contact us
      </a>
    );
  } else if (key === "student" || isCurrent) {
    action = (
      <button type="button" disabled className={`${btnSecondary} mt-6 w-full`}>
        {isCurrent ? "Current plan" : "Free plan"}
      </button>
    );
  } else if (paid) {
    // A paid subscriber changes plan in the Stripe portal, which prorates the change.
    action = (
      <button type="button" onClick={onManage} disabled={!enabled || busy !== null} className={`${btnSecondary} mt-6 w-full`}>
        {busy === "portal" ? "Opening…" : "Change in Stripe"}
      </button>
    );
  } else {
    action = (
      <button
        type="button"
        onClick={() => onChoose(key as PaidPlan)}
        disabled={!enabled || busy !== null}
        className="gradient-btn mt-6 inline-flex min-h-11 w-full items-center justify-center rounded-full px-5 text-sm font-semibold disabled:opacity-60"
      >
        {busy === key ? "Redirecting…" : enabled ? `Choose ${plan.name}` : "Unavailable"}
      </button>
    );
  }

  return (
    <div
      onMouseMove={spotlight}
      className={`spot relative flex flex-col overflow-hidden rounded-[20px] border bg-white p-6 transition duration-300 hover:-translate-y-1 hover:shadow-theme-lg dark:bg-dark-secondary ${
        isCurrent ? "plan-hot shadow-theme-lg" : "border-gray-200 shadow-theme-xs dark:border-white/10"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-semibold text-gray-800 dark:text-white/90">{plan.name}</h3>
        {isCurrent ? <Badge tone="violet">Your plan</Badge> : plan.popular ? <Badge tone="blue">Popular</Badge> : null}
      </div>
      <p className="mt-4 text-3xl font-bold tabular-nums text-gray-800 dark:text-white/90">
        {value === null ? "Custom" : <Montant valeur={value} />}
        {value !== null && value > 0 && (
          <span className="ml-1 text-sm font-normal text-gray-500">{period === "yearly" ? "/ year" : "/ month"}</span>
        )}
      </p>
      <p className="mt-2 min-h-[40px] text-sm text-gray-500 dark:text-gray-400">{plan.description}</p>
      {action}
      <ul key={period} className="mt-6 space-y-2.5">
        {plan.features.map((f, j) => (
          <li
            key={f}
            className="pop-in flex items-start gap-2.5 text-sm text-gray-700 dark:text-gray-300"
            style={{ animationDelay: `${j * 50}ms` }}
          >
            <span className="mt-0.5 text-success-600">
              <Icon name="check" className="size-4" />
            </span>
            {f}
          </li>
        ))}
      </ul>
    </div>
  );
}

function InvoiceRow({ inv, index, copied, onCopy }: { inv: Invoice; index: number; copied: boolean; onCopy: () => void }) {
  const [label, tone] = INVOICE_LABEL[inv.status] ?? [inv.status, "bg-gray-100 text-gray-600 dark:bg-white/10 dark:text-gray-300"];
  const action =
    "inline-flex h-8 items-center rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-600 transition hover:-translate-y-0.5 hover:border-primary-300 hover:text-primary-600 dark:border-white/10 dark:bg-white/5 dark:text-gray-300";
  return (
    <li
      className="pop-in group flex flex-wrap items-center gap-4 px-5 py-4 transition hover:bg-gray-50 dark:hover:bg-white/5"
      style={{ animationDelay: `${Math.min(index, 8) * 60}ms` }}
    >
      <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-50 text-primary-600 dark:bg-primary-500/15 dark:text-primary-300">
        <Icon name="notes" className="size-5" />
      </span>
      <div className="min-w-[150px] flex-1">
        <p className="text-sm font-semibold text-gray-800 dark:text-white/90">{inv.number ?? "Invoice"}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400">{shortDate(inv.created)}</p>
      </div>
      <p className="w-28 text-right text-sm font-semibold tabular-nums text-gray-800 dark:text-white/90">{formatMoney(inv.amount, inv.currency)}</p>
      <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${tone}`}>{label}</span>
      <div className="flex items-center gap-2">
        {inv.number && (
          <button type="button" onClick={onCopy} className={action}>
            {copied ? "Copied" : "Copy number"}
          </button>
        )}
        {inv.hosted_url && (
          <a href={inv.hosted_url} target="_blank" rel="noreferrer" className={action}>
            View
          </a>
        )}
        {inv.pdf_url && (
          <a href={inv.pdf_url} target="_blank" rel="noreferrer" className={action}>
            PDF
          </a>
        )}
      </div>
    </li>
  );
}

function EmptyInvoices({ hasAny }: { hasAny: boolean }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <span className="inline-flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary-100 to-violet-100 text-primary-500 dark:from-primary-500/20 dark:to-violet-500/20">
        <Icon name="notes" className="size-6" />
      </span>
      <p className="mt-4 font-semibold text-gray-800 dark:text-white/90">{hasAny ? "No invoice with this status" : "No payments yet"}</p>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
        {hasAny ? "Choose another filter." : "Your invoices will appear here after your first payment."}
      </p>
    </div>
  );
}
