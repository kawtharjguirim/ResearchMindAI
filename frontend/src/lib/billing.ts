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

export const billingApi = {
  me: () => request<BillingStatus>("/billing/me"),
  checkout: (plan: PaidPlan, interval: Interval) =>
    request<{ url: string }>("/billing/checkout", { method: "POST", body: JSON.stringify({ plan, interval }) }),
  portal: () => request<{ url: string }>("/billing/portal", { method: "POST" }),
};
