import { inspect, type Engine } from "../engine.ts";
import { GATES, isOpen, isSerious, type Finding, type Gate, type Request } from "../kernel/job.ts";
import { deskFor, workFolder } from "./desk.ts";

export type Diagnosis = { gate: Gate | null; findings: Finding[]; later: Finding[]; minor: Finding[]; reviewer: string };

/** Takes a text that exists through the gates in their order, and names the first one that it fails. It repairs nothing. */
export async function diagnose(engine: Engine, request: Request, text: string): Promise<Diagnosis> {
  const folder = workFolder(engine.host, "diagnose", [request, text]);
  const here = await deskFor(engine, request, folder);
  const { findings: [all = []], reviewer } = await inspect(engine, here, folder, [{ id: "T1", text }]);
  const open = all.filter(isOpen);
  const serious = open.filter(isSerious);
  const gate = GATES.find((each) => serious.some((finding) => finding.gate === each)) ?? null;
  return { gate, findings: serious.filter((finding) => finding.gate === gate), later: serious.filter((finding) => finding.gate !== gate), minor: open.filter((finding) => !isSerious(finding)), reviewer: reviewer.model };
}

const line = ({ gate, severity, quote, defect }: Finding): string => `- ${gate}, ${severity}: ${quote ? `"${quote}" ` : ""}${defect}`;
export const diagnosisText = ({ gate, findings, later, minor, reviewer }: Diagnosis): string => [
  gate ? `The text fails at the gate "${gate}".\n${findings.map(line).join("\n")}` : "The text passes every gate. If its results are weak, look at the offer, the audience or the channel before the words.",
  ...(later.length ? [`Found at later gates, and maybe gone once the first one is repaired:\n${later.map(line).join("\n")}`] : []),
  ...(minor.length ? [`${minor.length} small points:\n${minor.map(line).join("\n")}`] : []), `Reviewer: ${reviewer}.`,
].join("\n\n");
