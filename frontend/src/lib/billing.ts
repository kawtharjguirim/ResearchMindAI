import { request } from "./api";

export type PaidPlan = "researcher" | "lab";
export type Interval = "monthly" | "yearly";

// Plan state as the backend sees it. It only changes through Stripe's webhook, never from the browser.
export type BillingStatus = {
  enabled: boolean; // false while the Stripe keys are not configured on the server
  plan: "student" | PaidPlan;
  status: string; // free, active, trialing, past_due, canceled, ...
  current_period_end: string | null;
  can_manage: boolean; // true once a Stripe customer exists (billing portal available)
};

// Window event sent whenever the plan may have changed, so the sidebar and the billing page reload their status.
export const BILLING_CHANGED = "billing:changed";
export function notifyBillingChanged() {
  window.dispatchEvent(new Event(BILLING_CHANGED));
}

export type Invoice = {
  id: string;
  number: string | null;
  created: string | null;
  amount: number; // en centimes
  currency: string;
  status: string; // paid, open, uncollectible, void, draft
  hosted_url: string | null;
  pdf_url: string | null;
};

// Everything the billing page shows, read from Stripe on the server.
export type Overview = {
  enabled: boolean;
  plan: "student" | PaidPlan;
  status: string;
  can_manage: boolean;
  interval: Interval | null;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  upcoming: { amount: number; currency: string } | null;
  invoices: Invoice[];
};

export const billingApi = {
  me: () => request<BillingStatus>("/billing/me"),
  overview: () => request<Overview>("/billing/overview"),
  checkout: (plan: PaidPlan, interval: Interval) =>
    request<{ url: string }>("/billing/checkout", { method: "POST", body: JSON.stringify({ plan, interval }) }),
  portal: () => request<{ url: string }>("/billing/portal", { method: "POST" }),
};
