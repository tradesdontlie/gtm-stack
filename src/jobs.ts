import type { LayerId } from "./layers.ts";

// The kinds of work, for `gtm_go`. The agent that reads the request names the job, and the program does the rest of the start.
// A table of words in code was tried for this first. On 60 requests that it had never seen, it settled 8 and got 2 of them wrong.

export type Lane = "fast" | "package" | "work";
type Job = {
  about: string;
  lane: Lane;
  /** Skills whose text the first steps need. Every later one is read when its step comes. */
  first?: readonly string[];
  /** Layers whose fields the first steps fill in. */
  fields?: readonly LayerId[];
  /** A writer of its own does the first version, so the steps need no other skill. */
  written?: true;
};

/**
 * `fast`: words or advice that nobody outside sees until the owner uses them. No package and no reviewer.
 * `package`: work that ends in something to say yes to. `work`: everything else, with a playbook of its own.
 */
export const JOBS: Readonly<Record<string, Job>> = {
  launch: { about: "Take a product to market, end to end: price, page, emails and plan. Nothing is approved yet.", lane: "package", written: true },
  "launch-records": { about: "Go on with a launch whose package already holds records, such as claims and layers. Never for a new one.", lane: "package", first: ["success-first", "claims"], fields: ["market", "icp"] },
  "market-intel": { about: "Learn about a market, buyers, rivals or their prices. Only findings are wanted.", lane: "work" },
  "demand-validation": { about: "Find out whether anyone would buy, before building or spending more.", lane: "work" },
  "funnel-diagnosis": { about: "Signups, sales or bookings dropped or never worked. Find the step that loses people.", lane: "work" },
  "live-forensics": { about: "A campaign that runs right now broke or burns money today. Urgent.", lane: "work" },
  "optimize-metric": { about: "Improve one number again and again, in a repeating loop.", lane: "work" },
  "unit-cost": { about: "One cost is too high, such as the price of a lead or a customer.", lane: "work" },
  reposition: { about: "Same product, new story, category or audience.", lane: "work" },
  "message-test": { about: "Test on real buyers which message works better.", lane: "work" },
  "message-parity": { about: "Compare what is live everywhere with the words that were approved.", lane: "work" },
  "phased-rollout": { about: "One product in stages: a pilot, then the launch, then expansion.", lane: "package" },
  "brief-to-ready": { about: "A plan is nearly finished. Close its gaps.", lane: "package" },
  "launch-brief": { about: "The plan is finished. Submit it for approval.", lane: "package" },
  release: { about: "The owner approved it. Carry it out.", lane: "package" },
  "launch-queue": { about: "Several products or launches side by side, with shared dates and people.", lane: "package" },
  "research-run": { about: "Research that goes on alone, for hours or until a count is reached.", lane: "work" },
  pickup: { about: "Go on with earlier work, or find what went out of date in it.", lane: "package" },
  pause: { about: "Stop a launch or campaign cleanly, for now.", lane: "package" },
  "author-a-module": { about: "Build or change a reusable module of this suite for a kind of client.", lane: "work" },
  "copy:fill-desk": { about: "Find out what is worth posting or answering now, and write it.", lane: "work" },
  "copy:produce-asset": { about: "Write one text: a post, an email, an ad, a flyer, a page.", lane: "fast" },
  "copy:campaign-set": { about: "Write two or more texts for one offer that is already decided.", lane: "work" },
  "copy:rewrite": { about: "Say an existing text shorter, clearer or in another tone.", lane: "fast" },
  "copy:tune-element": { about: "Better versions of one small piece: a headline, a subject line, a button.", lane: "fast" },
  "copy:diagnose-copy": { about: "Say why a text or page does not work, when the words are suspected.", lane: "fast" },
  "copy:explore-angles": { about: "Ideas, hooks or directions. No finished text.", lane: "fast" },
  "copy:message-match": { about: "Compare what an advert promises with what its page or product says.", lane: "fast" },
  "copy:mine-voice-of-customer": { about: "Collect customers' own words from reviews, calls or forums.", lane: "work" },
  "copy:submit-copy": { about: "A text was chosen. Get it ready for approval.", lane: "work" },
  "copy:blind-compare": { about: "Judge two versions of a text without knowing which is which.", lane: "work" },
  "copy:author-entry": { about: "Save a rule, a banned phrase, a voice or a style for all later texts.", lane: "work" },
  "figure-it-out": { about: "Go-to-market work that fits none of these.", lane: "work" },
};

export const jobTable = (): string => Object.entries(JOBS).map(([job, { about }]) => `${job}: ${about}`).join("\n");

/** Where the instructions of a job stand, from the folder of the plugin. */
export const playbookOf = (job: string): string =>
  job === "figure-it-out" ? "skills/figure-it-out/SKILL.md" : job.startsWith("copy:") ? `skills/copy-mode/playbooks/${job.slice(5)}.md` : `skills/gtm-mode/playbooks/${job}.md`;
