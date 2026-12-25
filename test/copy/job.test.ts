import assert from "node:assert/strict";
import { test } from "node:test";
import { apply, bars, chosenIn, type Event, type Finding, isSettled, type Job, MOST_ROUNDS, Refused, stage, surplus, type Verdict, versions } from "../../copy/kernel/job.ts";
import { finding, plan, request, verdict } from "./support.ts";

const run = (...events: Event[]): Job => events.reduce<Job | null>(apply, null)!;
const START: Event[] = [{ kind: "requested", id: "j1", request: request() }, { kind: "planned", plan: plan() }, { kind: "confirmed", angles: [0, 1, 2], by: "owner" }];
const drafted = (angle: number): Event => ({ kind: "drafted", draft: `d${angle}`, angle, text: `Text ${angle}` });
const DRAFTED = [0, 1, 2].map(drafted);
const pass = (draft: string, basis = "b"): Event => ({ kind: "judged", draft, verdict: verdict([], basis) });
const fail = (draft: string, ...findings: Finding[]): Event => ({ kind: "judged", draft, verdict: verdict(findings.length ? findings : [finding({})]) });
const ranked = (...order: string[]): Event => ({ kind: "ranked", order, learned: 0 });
const YOURS: Event[] = [...START, ...DRAFTED, ...["d0", "d1", "d2"].map((id) => pass(id)), ranked("d1", "d0", "d2")];
const CHOSEN: Event[] = [...YOURS, { kind: "chosen", draft: "d0" }];
const post = (basis = "b"): Event => ({ kind: "posted", where: "email", basis });

test("the stage follows from the records", () => {
  assert.equal(stage(run(START[0]!)), "requested");
  assert.equal(stage(run(...START.slice(0, 2))), "planned");
  assert.equal(stage(run(...START, ...DRAFTED)), "working");
  assert.equal(stage(run(...YOURS.slice(0, -1))), "working", "nobody has put the versions in order yet");
  assert.equal(stage(run(...YOURS)), "yours");
});

test("no path of records posts a text without a review, a ranking and a choice, and none reaches a third revision", () => {
  const moves: Event[] = [
    { kind: "planned", plan: plan() }, { kind: "confirmed", angles: [0, 1, 2, 3], by: "judge" }, ...[0, 1, 2, 3].map(drafted), pass("d0"), fail("d0"), pass("d1"), fail("d1"), pass("d2"), pass("d3"),
    { kind: "revised", draft: "d0", text: "New" }, { kind: "set aside", drafts: ["d0"] }, { kind: "set aside", drafts: ["d1"] }, ranked("d1", "d0", "d2", "d3"), ranked("d2", "d3", "d1"), ranked("d0", "d2", "d3"), ranked("d2", "d3"),
    { kind: "chosen", draft: "d0" }, { kind: "chosen", draft: "d2" }, { kind: "edited", draft: "d0", text: "Mine" }, { kind: "vouched", reasons: { Text: "Seen." } }, post(), { kind: "chosen", draft: "d1", by: "judge" }, { kind: "rejected", why: "No" },
  ];
  const seen = new Map<string, Job>();
  const queue: { job: Job; path: string[] }[] = [{ job: run(START[0]!), path: [] }];
  let [posts, picks, asides] = [0, 0, 0];
  while (queue.length) {
    const { job, path } = queue.pop()!;
    for (const event of moves) {
      let next: Job;
      try {
        next = apply(job, event);
      } catch (error) {
        assert.ok(error instanceof Refused, String(error));
        continue;
      }
      // Texts and verdicts that a person adds without end do not make a new state.
      const key = JSON.stringify([next.plan !== undefined, next.picks, next.ranking, next.accepted, next.posted, next.picker, next.rejected, next.drafts.map(({ id, state, rounds, byOwner, verdicts }) => [id, state, rounds, byOwner, verdicts.at(-1)?.findings.length]).sort()]);
      const steps = [...path, event.kind];
      asides += Number(event.kind === "set aside");
      assert.ok(next.drafts.filter(({ state }) => state === "chosen").length <= 1, "two versions are chosen at once");
      for (const draft of next.drafts) assert.ok(draft.rounds <= MOST_ROUNDS);
      if (next.picker) {
        picks++;
        assert.equal(chosenIn(next)?.id, next.ranking!.order[0], "the reviewer took something else than its first version");
      }
      if (next.posted !== undefined) {
        posts++;
        assert.equal(event.kind, "posted", "a posted text changed");
        for (const needed of ["confirmed", "judged", "ranked", "chosen"]) assert.ok(steps.includes(needed), `posted without "${needed}"`);
      }
      if (seen.has(key)) continue;
      seen.set(key, next);
      queue.push({ job: next, path: steps });
    }
  }
  assert.ok(seen.size > 500, `only ${seen.size} states were walked`);
  assert.ok(posts > 0 && picks > 0, "no path posts a text, or none is picked by the reviewer");
  assert.ok(asides > 0, "no path sets a draft aside");
});

test("a serious finding starts at most two revisions, and then the draft goes to the owner", () => {
  const fix = (text: string): Event => ({ kind: "revised", draft: "d0", text });
  const job = run(...START, ...DRAFTED, fail("d0"), fix("Once"), fail("d0"), fix("Twice"), fail("d0"));
  assert.equal(job.drafts[0]!.state, "escalated");
  assert.throws(() => apply(job, fix("Again")), Refused);
});

test("a small finding, an unclear one and one for the owner start no revision", () => {
  const state = (given: Partial<Finding>): string => run(...START, ...DRAFTED, fail("d0", finding(given))).drafts[0]!.state;
  assert.equal(state({ severity: "minor" }), "ready");
  assert.equal(state({ ruling: "dismissed" }), "ready");
  assert.equal(state({ ruling: "unclear" }), "escalated");
  assert.equal(state({ owner: true }), "escalated");
  assert.equal(state({}), "revising");
});

test("a draft that fails is repaired only while fewer than three are ready, and the one with the least wrong first", () => {
  const six: Event[] = [...START.slice(0, 2), { kind: "confirmed", angles: [0, 1, 2, 3, 4, 5], by: "judge" }, ...[0, 1, 2, 3, 4, 5].map(drafted)];
  assert.deepEqual(surplus(run(...six, pass("d0"), pass("d1"), pass("d2"), fail("d3"), fail("d4"), fail("d5"))), ["d3", "d4", "d5"]);
  const two = run(...six, pass("d0"), pass("d1"), fail("d2", finding({}), finding({ quote: "Other" })), fail("d3"), fail("d4", finding({}), finding({ quote: "Other" })), fail("d5", finding({}), finding({ quote: "Other" })));
  assert.deepEqual(surplus(two), ["d2", "d4", "d5"], "only one is missing, and d3 has the least wrong");
  assert.deepEqual(surplus(run(...six, ...[0, 1, 2, 3, 4, 5].map((i) => fail(`d${i}`)))).length, 3);
  assert.throws(() => apply(two, { kind: "set aside", drafts: ["d3"] }), Refused, "a draft that is needed cannot be dropped");
  assert.throws(() => apply(two, { kind: "set aside", drafts: ["d0"] }), Refused, "a draft that passed cannot be dropped");
  assert.equal(isSettled(apply(two, { kind: "set aside", drafts: ["d2", "d4", "d5"] })), false, "d3 still waits for its writer");
});

test("a ranking names every draft that passed, once and no other", () => {
  const settled = run(...START, ...DRAFTED, pass("d0"), fail("d1", finding({ ruling: "unclear" })), pass("d2"));
  for (const order of [["d0"], ["d0", "d2", "d1"], ["d0", "d0"], []]) assert.throws(() => apply(settled, ranked(...order)), Refused, order.join());
  const job = apply(settled, ranked("d2", "d0"));
  assert.deepEqual(versions(job).map(({ id }) => id), ["d2", "d0"], "the one that failed is not offered");
  assert.throws(() => apply(job, ranked("d0", "d2")), Refused, "nobody ranks twice");
});

test("without a draft that passed, the owner sees the one with the least wrong", () => {
  const unclear = (n: number): Finding[] => Array.from({ length: n }, (_, i) => finding({ ruling: "unclear", quote: `${i}` }));
  const job = run(...START, ...DRAFTED, fail("d0", ...unclear(3)), fail("d1", ...unclear(1)), fail("d2", ...unclear(2)), ranked());
  assert.equal(stage(job), "yours");
  assert.deepEqual(versions(job).map(({ id }) => id), ["d1"]);
  assert.deepEqual(versions(apply(job, { kind: "chosen", draft: "d0" })).map(({ id }) => id), ["d0"], "what the owner took stays in front");
});

test("whoever takes another version gives the first one back, and the seconds add up", () => {
  const job = run(...YOURS, { kind: "chosen", draft: "d0", seconds: 12 }, { kind: "chosen", draft: "d2", seconds: 5 });
  assert.deepEqual(job.drafts.map(({ state }) => state), ["ready", "ready", "chosen"]);
  assert.equal(job.seconds, 17);
  assert.throws(() => apply(job, { kind: "edited", draft: "d0", text: "Mine" }), Refused, "only the chosen version is edited");
  assert.equal(apply(job, { kind: "chosen", draft: "d2", seconds: 3 }).seconds, 20, "taking the same one again is no mistake");
});

test("a job that was turned down holds no choice, and a check that was still running adds none", () => {
  const rejected: Event = { kind: "rejected", why: "Wrong idea", seconds: 10 };
  assert.deepEqual(run(...CHOSEN, rejected).drafts.map(({ state }) => state), ["ready", "ready", "ready"]);
  const editing = run(...CHOSEN, { kind: "edited", draft: "d0", text: "Mine" }, rejected);
  for (const late of [pass("d0"), { kind: "revised", draft: "d0", text: "New" }, { kind: "set aside", drafts: ["d0"] }] as Event[]) assert.throws(() => apply(editing, late), Refused, late.kind);
});

test("a failed draft that the owner changes stays in view while it is checked", () => {
  const doubts = (n: number): Finding[] => Array.from({ length: n }, (_, i) => finding({ ruling: "unclear", quote: `${i}` }));
  const failed = run(...START, ...DRAFTED, fail("d0", ...doubts(1)), fail("d1", ...doubts(2)), fail("d2", ...doubts(3)), ranked());
  assert.deepEqual(versions(apply(apply(failed, { kind: "chosen", draft: "d0" }), { kind: "edited", draft: "d0", text: "Mine" })).map(({ id }) => id), ["d0"]);
});

test("the owner's own text is reviewed and never revised by an agent", () => {
  const edited = run(...YOURS, { kind: "chosen", draft: "d0" }, { kind: "edited", draft: "d0", text: "Mine" });
  assert.equal(stage(edited), "working");
  const judged = apply(edited, fail("d0"));
  assert.equal(judged.drafts[0]!.state, "chosen");
  assert.equal(stage(judged), "yours");
  assert.throws(() => apply(judged, { kind: "revised", draft: "d0", text: "Agent" }), Refused);
});

test("a text is posted once, only as it was reviewed, and only when somebody took it", () => {
  const posted = run(...CHOSEN, post());
  assert.deepEqual([stage(posted), posted.posted], ["posted", "email"]);
  assert.throws(() => run(...CHOSEN, post("a price changed")), /changed after the review/u);
  assert.throws(() => run({ kind: "requested", id: "j1", request: request({ practice: true }) }, ...CHOSEN.slice(1), post()), /practice/u);
  assert.throws(() => run(...YOURS, post()), /Nobody has taken a version/u);
  assert.throws(() => apply(posted, post()), Refused);
});

test("the reviewer takes only its first version, never over the owner's choice, and the owner can take another", () => {
  const [best, second] = run(...YOURS).ranking!.order;
  const pick = (draft: string): Event => ({ kind: "chosen", draft, by: "judge" });
  const picked = run(...YOURS, pick(best!));
  assert.equal(picked.picker, "judge");
  assert.throws(() => run(...YOURS, pick(second!)), /only its own first version/u);
  assert.throws(() => run(...YOURS, { kind: "chosen", draft: second! }, pick(best!)), /only when nobody/u);
  assert.equal(apply(picked, { kind: "chosen", draft: second! }).picker, undefined);
  assert.equal(apply(picked, { kind: "edited", draft: best!, text: "Mine" }).picker, undefined);
});

test("a statement without proof keeps a text back, and only a doubt of the reviewer gives way to a reason", () => {
  const doubt = finding({ gate: "veracity", quote: "nine minutes" });
  const given: Verdict = verdict([doubt]);
  assert.equal(bars(given, {}).length, 1);
  assert.equal(bars(given, { "nine minutes": "The test log of May shows it." }).length, 0);
  assert.equal(bars(verdict([{ ...doubt, from: "program" }]), { "nine minutes": "Trust me." }).length, 1);
  assert.equal(bars(verdict([finding({ gate: "slop" })]), {}).length, 0, "taste is the owner's");
  const doubted = run(...START, ...DRAFTED, fail("d0", { ...doubt, ruling: "unclear" }), pass("d1"), pass("d2"), ranked("d1", "d2"), { kind: "chosen", draft: "d0" });
  assert.throws(() => apply(doubted, post()), /no proof: nine minutes/u);
  assert.equal(stage(apply(apply(doubted, { kind: "vouched", reasons: { "nine minutes": "The test log of May shows it." } }), post())), "posted");
});
