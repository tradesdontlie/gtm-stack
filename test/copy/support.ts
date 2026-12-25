import type { Finding, Plan, Request, Verdict } from "../../copy/kernel/job.ts";

export const request = (more: Partial<Request> = {}): Request => ({
  product: "Tablepay", what: "a payroll app for restaurants", reader: "the owner of one small restaurant who runs payroll by hand", awareness: "problem",
  channel: "email", action: { do: "start the free trial", words: ["free trial"] },
  facts: [
    { id: "F1", text: "Imports hours from Square and Toast.", source: "practice" },
    { id: "F2", text: "Splits pooled tips by hours worked.", source: "practice" },
    { id: "F3", text: "Median payroll run 7 minutes 40 seconds, over 212 runs in October 2026.", source: "practice" },
    { id: "F4", text: "Free trial is 30 days. No card needed.", source: "practice" },
    { id: "F5", text: "Price is $49 a month plus $5 per employee.", source: "practice" },
    { id: "F6", text: "Files federal payroll tax, and state payroll tax in 41 states.", source: "practice" },
  ],
  language: [{ text: "It never stops being Thursday.", source: "practice", permission: "public" }],
  rivals: [{ text: "Payroll made easy for busy teams. Save time, stay compliant, and focus on what you do best.", source: "practice" }],
  ...more,
});

export const plan = (more: Partial<Plan> = {}): Plan => ({
  reader: "a tired owner", promise: "tipped payroll in under ten minutes", proof: ["F3"], criteria: ["Names the trial once", "Says who it is for"],
  angles: Array.from({ length: 8 }, (_, i) => ({ idea: `Idea ${i}`, chance: i < 4 ? 0.05 : 0.2 })), style: "sales-email", voice: "peer-note", why: "One owner writes to another.", ...more,
});

export const finding = (more: Partial<Finding>): Finding =>
  ({ gate: "density", severity: "major", quote: "Text", defect: "Adds nothing.", replacement: "", from: "reviewer", ruling: "upheld", ...more });
export const verdict = (findings: Finding[], basis = "b"): Verdict => ({ basis, findings, reviewer: { model: "stand-in", weaker: false } });
