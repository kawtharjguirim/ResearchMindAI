"use client";

// Sidebar card with the plan read from the server (never a fixed text).
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { BILLING_CHANGED, billingApi, type BillingStatus } from "@/lib/billing";

const PLAN_LABEL: Record<BillingStatus["plan"], string> = { student: "Student", researcher: "Researcher", lab: "Lab" };
const STATUS_LABEL: Record<string, string> = {
  free: "Free",
  active: "Active",
  trialing: "Trial",
  past_due: "Payment late",
  canceled: "Cancelled",
  unpaid: "Unpaid",
  incomplete_expired: "Expired",
};

export function PlanWidget() {
  const pathname = usePathname();
  const [plan, setPlan] = useState<BillingStatus | null>(null);

  // Reloads when the page changes and whenever the plan is reported as changed (after a payment).
  useEffect(() => {
    let alive = true;
    const load = () => {
      billingApi
        .me()
        .then((s) => alive && setPlan(s))
        .catch(() => alive && setPlan(null));
    };
    load();
    window.addEventListener(BILLING_CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(BILLING_CHANGED, load);
    };
  }, [pathname]);

  // Nothing is shown until the real plan is known, so a wrong plan is never displayed.
  if (!plan) return null;

  const paid = plan.plan !== "student";
  const detail = paid
    ? plan.current_period_end
      ? `Renews on ${new Date(plan.current_period_end).toLocaleDateString()}`
      : "Thank you for supporting ResearchMind"
    : "Free during the beta";

  return (
    <div className="widget-bg rounded-2xl px-4 pb-4 pt-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold text-gray-800 dark:text-white/90">{PLAN_LABEL[plan.plan]} plan</p>
        <span className="rounded-full bg-white px-2 py-0.5 text-xs font-medium text-[#344054] dark:bg-white/10 dark:text-white/70">
          {STATUS_LABEL[plan.status] ?? plan.status}
        </span>
      </div>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{detail}</p>
      <Link href="/billing" className="mt-4 inline-flex text-sm font-medium text-primary-600 hover:text-primary-700 dark:text-primary-300">
        {paid ? "Manage plan" : "Upgrade to Researcher plan"}
      </Link>
    </div>
  );
}
