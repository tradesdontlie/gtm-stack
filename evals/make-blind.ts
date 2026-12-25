import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { askReviewer, REVIEWERS } from "../src/reviewers.ts";
import { jobTable } from "../src/jobs.ts";

// Asks a model of another vendor for router cases. It sees what each job is about and none of the words that code looks for.
const answer = await askReviewer(REVIEWERS.gemini, `Here are kinds of work, as "name: what it is about":\n\n${jobTable()}\n\nWrite 60 requests that owners of very different small businesses type on a phone to an assistant that knows nothing about them yet. They are in a hurry: short, lower case, typing mistakes, slang, some with only a few words, some rambling. Do not repeat the words of the descriptions above. Write one for each kind of work, and spread the rest over the most common kinds. Make 12 of the 60 requests that are none of these kinds of work, although they mention customers, sales, emails, ads or money. A request must have one clear right answer.\n\nAnswer with JSON only: an array of {"request": "...", "job": "name, or none"}.`, 300_000);
const cases = JSON.parse(answer.slice(answer.indexOf("["), answer.lastIndexOf("]") + 1)) as { request: string; job: string }[];
writeFileSync(join(import.meta.dirname, "router.blind.json"), `${JSON.stringify({ about: "Written by Gemini from the names of the jobs, on 2026-12-24. They were first used to reject a table of words in code.", cases: cases.map((c) => ({ ...c, level: "blind" })) }, null, 1)}\n`);
console.log(cases.length);
