import { inParallel } from "../../src/parallel.ts";
import { codeFindings, inspect, type Engine, type Room } from "../engine.ts";
import { draftPacket, OWN_WAY, settingOf, type Text } from "../gates/review.ts";
import { wordsOf } from "../gates/words.ts";
import { ask, jsonIn } from "../kernel/ask.ts";
import { isOpen, isSerious, type Request } from "../kernel/job.ts";
import { devicesFor } from "../lexicon/lexicon.ts";
import { deskFor, workFolder } from "./desk.ts";

const EACH = 4;
const LONGEST = 20;
export type Hook = { text: string; angle: string; chance: number };

/** Two hooks are the same when they share most of their words. */
function isSame(a: string, b: string): boolean {
  const [one, two] = [new Set(wordsOf(a)), new Set(wordsOf(b))];
  return [...one].filter((word) => two.has(word)).length / Math.min(one.size, two.size) >= 0.7;
}
export const withoutTwins = (hooks: readonly Hook[]): Hook[] => hooks.filter((hook, i) => !hooks.slice(0, i).some((earlier) => isSame(earlier.text, hook.text)));

/** The brief of an element: a few words, which need not ask for the action. */
const forElement = ({ desk, held, basis }: Room): Room => {
  const style = { ...desk.style, words: { min: 1, max: LONGEST } };
  const request = { ...desk.request, action: { ...desk.request.action, words: [] } };
  return { basis, desk: { ...desk, style, request }, held: { ...held, style, request, channel: null } };
};

/** Short openings on every angle, each angle in its own context and with a device of its own, without twins and without the ones that fail a gate. */
export async function hooks(engine: Engine, request: Request, element: string): Promise<{ hooks: Hook[]; made: number; twins: number }> {
  const folder = workFolder(engine.host, "hooks", [request, element]);
  const here = forElement(await deskFor(engine, request, folder));
  const read = (answer: string): string[] => {
    const given = jsonIn(answer);
    if (!Array.isArray(given) || !given.length || !given.every((text) => typeof text === "string" && text.trim())) throw new Error("The answer is not a list of lines.");
    return given.slice(0, EACH) as string[];
  };
  const devices = devicesFor(here.desk.generative, settingOf(here.desk));
  const made = await inParallel(here.desk.plan.angles.filter(({ idea }) => idea !== OWN_WAY).map((angle, i) => ({ ...angle, device: devices[i % devices.length] })), 4, async ({ idea, chance, device }): Promise<Hook[]> => {
    const { role, prompt } = draftPacket(here.desk, idea, device);
    const task = `${prompt}\n\nDo not write the whole text. Write only its ${element}, in ${EACH} clearly different versions of at most ${LONGEST} words. Answer with JSON only: ["...", "..."]`;
    return (await ask(folder, { role, prompt: task }, read, engine.start)).value.map((text) => ({ text: text.trim(), angle: idea, chance }));
  });
  const all = made.flat();
  const single = withoutTwins(all);
  const sound = single.filter(({ text }) => !codeFindings(here, text).some((finding) => finding.ruling === "upheld" && isSerious(finding)));
  const texts = sound.map(({ text }, i): Text => ({ id: `T${i + 1}`, text }));
  const { findings } = await inspect(engine, here, folder, texts);
  return { made: all.length, twins: all.length - single.length, hooks: sound.filter((_, i) => !findings[i]!.some((finding) => isOpen(finding) && isSerious(finding))) };
}
