import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join, resolve, sep } from "node:path";
import { below, isElsewhere, isPrivate, LIST_FILE, locate, PRIVATE_FOLDER, PRIVATE_NAME, RUN_FILE, runIn, WINDOWS, type RunState } from "./paths.ts";
import { simpleCommands, type Command } from "./shell.ts";

/**
 * A Claude Code PreToolUse hook. It stops an agent from doing by mistake what only the owner may do.
 * It works from lists, so it is not complete, and it is no defence against a hostile program.
 * The seals and the owner's signatures are what a hostile program would still have to get past.
 */

type Call = { tool_name: string; tool_input: Record<string, unknown>; cwd: string };
type Setting = { home: string; projectDir?: string | undefined };
/** A folder with a run in it. */
type Run = { folder: string; state: RunState };
/** The answer to Claude Code, with the reason in one sentence. "ask" puts the call to the person, whatever the permission mode. */
export type Decision = { decision: "deny" | "ask"; reason: string };

const words = (text: string): ReadonlySet<string> => new Set(text.split(/\s+/u).filter(Boolean));

const WRITE_TOOLS = words("Write Edit MultiEdit NotebookEdit");
const SHELL_TOOLS = words("Bash PowerShell Monitor");

// --- Which tool names act outward ------------------------------------------

/** The first of these words in a tool's name is its verb, and the verb decides. */
const READS = words(`
  get list search read find fetch query describe check count view show preview lookup browse
  export download analyze validate verify inspect estimate simulate summarize`);
const ACTS = words(`
  send publish buy purchase pay deploy submit share broadcast announce notify tweet dm
  charge refund transfer donate subscribe book push merge respond`);
/** Acts that are also names of things: "post_message" posts, but "post_search" searches. */
const ACTS_OR_THINGS = words("post reply forward call launch invite comment checkout release message email order dial upload approve approval");
const RECORDS = words("analytics history insights metrics stats status transcript");
/** These verbs act outward only when they make or change one of the things below, or one of the acts above. */
const MAKES = words(`
  create make add new open start schedule place set update edit change write review
  delete remove cancel enable activate resume`);
const OUTWARD_THINGS = words("pr issue campaign ad payment invoice subscription budget event product customer chat vacation");

/** T3 Code's tools for the owner and their agents, which stay on this machine whatever their name says. */
const LOCAL_TOOLS = /^mcp__t3-code__(?:send_to_user|t3_submit_output|t3_thread_send|t3_thread_launch|t3_attachment_prepare_upload)$/u;
/** Whatever the tools of these services make or change is on the internet, also a file. */
const CODE_HOST = /git(?:hub|lab)/iu;

/** The words after the server's name: `create`, `pr` for `mcp__github__createPullRequest`. */
const nameOf = (tool: string): string[] =>
  tool.split("__").slice(2).join("_")
    .replace(/([a-z\d])([A-Z])/gu, "$1_$2").toLowerCase()
    .replace(/pull[_-]?request/gu, "pr")
    .split(/[^a-z\d]+/u).filter(Boolean);
/** In "draft_and_send", the second act decides. */
const hasSecond = (name: readonly string[], ...acts: ReadonlySet<string>[]): boolean =>
  name.some((word, i) => word === "and" && acts.some((list) => list.has(name[i + 1] ?? "")));

function isOutwardTool(tool: string): boolean {
  if (tool === "PublishPlugin") return true;
  if (!tool.startsWith("mcp__") || LOCAL_TOOLS.test(tool)) return false;
  const name = nameOf(tool);
  if (hasSecond(name, ACTS, ACTS_OR_THINGS)) return true;
  const at = name.findIndex((word) => [READS, ACTS, ACTS_OR_THINGS, MAKES].some((list) => list.has(word)) || word === "draft");
  const verb = name[at] ?? "";
  if (ACTS.has(verb)) return true;
  const next = name[at + 1] ?? "";
  if (ACTS_OR_THINGS.has(verb)) return !READS.has(next) && !RECORDS.has(next);
  if (!MAKES.has(verb)) return false;
  if (CODE_HOST.test(tool)) return true;
  if (name.some((word) => ACTS.has(word))) return true;
  if (name.at(-1) === "draft") return false;
  return name.map((word) => word.replace(/s$/u, "")).some((word) => ACTS_OR_THINGS.has(word) || OUTWARD_THINGS.has(word));
}

// --- What the tools of other servers do with files ------------------------------

const CHANGES_FILES = words(`
  write create make add new set update edit change delete remove replace insert append move rename copy save patch`);
const changesFiles = (name: readonly string[]): boolean =>
  CHANGES_FILES.has(name.find((word) => READS.has(word) || CHANGES_FILES.has(word)) ?? "") || hasSecond(name, CHANGES_FILES);

/** The names of inputs that hold a path: `path`, `file_path`, `relativePath`, `paths`, `source`, `destination`. */
const PATH_INPUT = /(?:paths?|files?|file_?names?|folder|dir|directory|cwd|source|src|destination|dest|target)$/iu;
/** Of those, the ones that say where something comes from or where a tool works. Only a move changes them. */
const ONLY_READ = /^(?:source|src|from|cwd|project|repo|root|workspace)/iu;

/** Every text in a tool's input that stands under the name of a path, with that name. */
function pathsIn(value: unknown, name = ""): [name: string, path: string][] {
  if (typeof value === "string") return PATH_INPUT.test(name) ? [[name, value]] : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([key, item]) => pathsIn(item, Array.isArray(value) ? name : key));
}

// --- Which shell commands act outward ----------------------------------------

/** Matched against one simple command. A word that held spaces is shown as `_`, so quoted text cannot match. */
const OUTWARD_COMMANDS: readonly RegExp[] = [
  /^gh (?:(?:-R|--repo)[ =]?\S+ )*(?:pr|issue|release|gist|repo) (?:(?:-R|--repo)[ =]?\S+ )*(?:create|new|comment|edit|merge|review|close|reopen|upload|delete)(?= |$)/u,
  /^git (?:(?:-C|-c|--git-dir|--work-tree) \S+ |-\S+ )*(?:subtree |lfs )?push(?= |$)/u,
  /^(?:npm|pnpm|yarn|bun) (?:-\S+ )*(?:run )?(?:publish|deploy)(?= |$)/u,
  /^(?:(?:npm|pnpm|yarn|bun) (?:\S+ )*?)?wrangler(?:@\S+)? (?:\S+ )*?(?:deploy|publish)(?= |$)/u,
  /^whop (?:\S+ )*?(?:create|publish|deploy)(?= |$)/u,
  /^gh (?:(?:-R|--repo)[ =]?\S+ )*(?:workflow run|run rerun)(?= |$)/u,
  /^(?:(?:npm|pnpm|yarn|bun) (?:\S+ )*?)?(?:vercel$|(?:vercel|netlify|netlify-cli)(?: \S+)*? (?:deploy|--prod(?:uction)?|promote)(?= |$))/u,
];

/** Words that may stand before the program that really runs. */
const PREFIXES = words("sudo env command exec nohup time timeout npx bunx pnpx xargs winpty wsl if then else elif do while until ! =");
const SHELLS = words("bash sh zsh dash pwsh powershell cmd");
const WEB_PROGRAMS = words("curl wget invoke-restmethod invoke-webrequest irm iwr");
const CURL_FLAGS_WITH_VALUE = "AbcCDeEhHKmoPQrtuUwxyYz";

/** Drops assignments and prefixes, and gives the program's plain name: `A=1 sudo /bin/git push` is `git push`. */
function fromProgram(command: readonly string[]): string[] {
  let rest = [...command];
  while (rest.length) {
    const first = rest[0]!;
    const assigned = /^\$[\w:]+=(.+)$/su.exec(first)?.[1];
    if (assigned) rest[0] = assigned;
    else if (PREFIXES.has(first.toLowerCase()) || /^(?:-.*|\d+[smh]?|\w+=.*|\$[\w:]+)$/su.test(first)) rest = rest.slice(1);
    else break;
  }
  const [program = "", ...args] = rest;
  // A program of this plugin can be started by its path alone, and then its folder tells which one it is.
  if (/\.ts$/iu.test(program)) return [program, ...args];
  return [program.replace(/^.*[\\/]/su, "").replace(/\.(?:exe|cmd|bat|ps1)$/iu, "").replace(/(?<=.)@.*$/su, "").toLowerCase(), ...args];
}

/** The switches of `Start-Process` that take no value. PowerShell also knows them by their first letters. */
const STARTS_WITHOUT_VALUE = /^-(?:n\w*|p\w*|u\w*|l\w*|wa\w*|wh\w*|co\w*|db|debug|vb|verbose)$/iu;
/** The command that `Start-Process` starts: the program and its words, by name or by place. A list has commas between its words. */
function startedBy(args: readonly string[]): string {
  let [file, given]: (string | undefined)[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (STARTS_WITHOUT_VALUE.test(arg)) continue;
    const value = arg.startsWith("-") ? args[++i] ?? "" : arg;
    if (/^-f\w*$/iu.test(arg)) file = value;
    else if (/^-a\w*$/iu.test(arg)) given = value;
    else if (arg.startsWith("-")) continue;
    else if (file === undefined) file = value;
    else given ??= value;
  }
  [file, given] = [file ?? "", given ?? ""];
  const quoted = (word: string): string => `'${word.replaceAll("'", "''")}'`;
  return [file.startsWith("$") ? file : quoted(file), given.includes(",") ? given.split(",").map((word) => (word.startsWith("$") ? word : quoted(word))).join(" ") : given].join(" ");
}
/** `typed` holds the words before anything was taken off, such as a program in a variable. */
type Step = Command & { typed: string[] };
/** Every simple command in the text, also those handed to another shell with `-c`. */
function commandsIn(text: string, powershell: boolean): Step[] {
  return simpleCommands(text, powershell).flatMap((command) => {
    const words = fromProgram(command.words);
    const [program = "", ...args] = words;
    const handedOver = (script: string, toPowershell: boolean, deeper: number): Step[] => [
      ...commandsIn(script, toPowershell).map((inner) => ({ ...inner, depth: command.depth + deeper + inner.depth })),
      { ...command, words: [], typed: [] },
    ];
    if (program === "eval") return handedOver(args.join(" "), powershell, 0);
    // `script -qc "..."` runs the text in a shell. `Start-Process` starts a program with a list of words or with one text.
    const recorded = program === "script" ? args.findIndex((arg) => /^(?:-\w*c|--command)$/u.test(arg)) : -1;
    if (recorded !== -1) return handedOver(args[recorded + 1] ?? "", false, 1);
    if (/^(?:start-process|saps)$/u.test(program)) return handedOver(startedBy(args), true, 0);
    const flag = SHELLS.has(program) ? args.findIndex((arg) => /^(?:-\w*c|-command|\/{1,2}c)$/iu.test(arg)) : -1;
    if (flag === -1) return [{ ...command, words, typed: command.words }];
    const script = args.slice(flag + 1);
    return handedOver(/sh$/u.test(program) && program !== "pwsh" ? script[0] ?? "" : script.join(" "), /^p/u.test(program), 1);
  });
}

const isWriteMethod = (method = ""): boolean => /^(?:post|put|patch|delete)$/iu.test(method);

/** A method that is given decides. Without one, a file or data makes it a POST, and `-G` turns the data into a question. */
/** After `--next`, curl makes another request, with flags of its own. */
function curlRequests(args: readonly string[]): string[][] {
  const requests: string[][] = [[]];
  for (const arg of args) {
    if (arg === "--next" || arg === "-:") requests.push([]);
    else requests.at(-1)!.push(arg);
  }
  return requests;
}

function sendsWithCurl(args: readonly string[]): boolean {
  let method: string | undefined;
  let [hasFile, hasData, asks] = [false, false, false];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (arg === "--get") asks = true;
    if (/^--(?:data|json)/u.test(arg)) hasData = true;
    if (/^--(?:form|upload-file)/u.test(arg)) hasFile = true;
    if (arg === "--request") method = args[++i];
    else if (arg.startsWith("--request=")) method = arg.slice(10);
    if (!/^-[^-]/u.test(arg)) continue;
    // Short flags can be joined, as in `-sXPOST`. The first one that takes a value takes the rest, or the next word.
    for (let f = 1; f < arg.length; f++) {
      const flag = arg[f]!;
      if (flag === "G") asks = true;
      if (!"dFTX".includes(flag) && !CURL_FLAGS_WITH_VALUE.includes(flag)) continue;
      const value = arg.slice(f + 1) || args[++i];
      if (flag === "X") method = value;
      if (flag === "d") hasData = true;
      if ("FT".includes(flag)) hasFile = true;
      break;
    }
  }
  return method ? isWriteMethod(method) : hasFile || (hasData && !asks);
}

/** Without a method, `gh api` posts as soon as it has a field. GraphQL posts every question too, so there the text decides. */
function sendsWithGitHubApi(args: readonly string[]): boolean {
  const line = args.join(" ");
  const hasBody = /(?:^| )--input(?=[ =])/u.test(line);
  if (args.includes("graphql")) return hasBody || /(?:^|=)\s*mutation\b/mu.test(args.join("\n"));
  const method = /(?:^| )(?:-X|--method)[ =]?([a-z]+)/iu.exec(line)?.[1];
  return method ? isWriteMethod(method) : hasBody || /(?:^| )(?:-[fF]|--(?:raw-)?field(?=[ =]))/u.test(line);
}

function sendsToWeb([program = "", ...args]: readonly string[]): boolean {
  if (!WEB_PROGRAMS.has(program)) return false;
  // In Windows PowerShell, `curl` and `wget` are other names for Invoke-WebRequest.
  const line = args.join(" ");
  if (/(?:^| )-(?:body|form|infile)(?=[ :]|$)/iu.test(line) || /(?:^| )-(?:custom)?method[ :]\s*["']?(?:post|put|patch|delete)\b/iu.test(line)) return true;
  if (program === "wget") return /(?:^| )--(?:(?:post|body)-(?:data|file)\b|method[ =](?:post|put|patch|delete)\b)/iu.test(line);
  return program === "curl" && curlRequests(args).some(sendsWithCurl);
}

const isOutwardCommand = (command: readonly string[]): boolean => {
  const line = command.map((word) => (/\s/u.test(word) ? "_" : word)).join(" ");
  const api = command[0] === "gh" ? command.indexOf("api") : -1;
  return sendsToWeb(command) || (api > 0 && sendsWithGitHubApi(command.slice(api))) || OUTWARD_COMMANDS.some((pattern) => pattern.test(line));
};

/** Signing, or loading a key into the agent, where any program could then sign with it. */
const usesKey = ([program, ...args]: readonly string[]): boolean =>
  program === "ssh-keygen" ? /(?:^| )-Y ?sign(?= |$)/u.test(args.join(" ")) : program === "ssh-add" && !args.some((arg) => /^-[lLdDxXT]$/u.test(arg));

/** The words after this program of the plugin, or null when the command does not start it. */
function argsOf(file: "src/cli.ts" | "copy/cli.ts", args: readonly string[], locateWord: (word: string) => string): readonly string[] | null {
  const isOurs = (word: string): boolean => `/${word.replaceAll("\\", "/")}`.toLowerCase().endsWith(`/${file}`) || inside(isPlugin, locateWord(word))?.toLowerCase() === file;
  const at = args.findIndex((arg) => /cli\.ts$/iu.test(arg) && isOurs(arg));
  return at === -1 ? null : args.slice(at + 1);
}
/** Commands of `cli.ts` that change what holds agents back. The others only read. */
const OWNER_COMMANDS = words("finish lock config bench heldout promote");
/** These sign. They are refused also when no run is active. */
const SIGNING_COMMANDS = words("setup sign accept refuse");
const ownArgs = (command: readonly string[], locateWord: (word: string) => string): readonly string[] =>
  (command[0] === "gtm" ? command.slice(1) : argsOf("src/cli.ts", command, locateWord) ?? []);
const isOwnerCommand = (command: readonly string[], locateWord: (word: string) => string): boolean => ownArgs(command, locateWord).some((arg) => OWNER_COMMANDS.has(arg));
const signs = (command: readonly string[], locateWord: (word: string) => string): boolean => {
  const args = ownArgs(command, locateWord);
  return !args.includes("autogtm") && args.some((arg) => SIGNING_COMMANDS.has(arg));
};
/** Commands of the copy engine that settle taste or approve a text. */
const TASTE_COMMANDS = words("desk adopt compare");
const settlesTaste = (command: readonly string[], locateWord: (word: string) => string): boolean => {
  const given = argsOf("copy/cli.ts", command, locateWord) ?? [];
  // Every flag of this program takes a value.
  const [name = ""] = given.filter((arg, i) => !arg.startsWith("-") && !/^--[^=]+$/u.test(given[i - 1] ?? ""));
  return TASTE_COMMANDS.has(name);
};
/** The same command inside a text that another program runs, as in `script -c "..."` or `Start-Process -ArgumentList`. */
const TASTE_WORD = String.raw`(?:[\s"',]+--[\w-]+(?:=|[\s"',]+)[^\s"',]+)*[\s"',]+(?:${[...TASTE_COMMANDS].join("|")})(?![\w.-])`;
const COPY_PROGRAM = /copy[\\/]+cli\.ts(?!\w)/iu;
const TASTE_IN_TEXT = new RegExp(`${COPY_PROGRAM.source}${TASTE_WORD}`, "iu");
/** The same command with the program in a variable. After the program itself, a variable is only the name of a job. */
const TASTE_BY_VARIABLE = new RegExp(String.raw`\$\{?\w+\}?${TASTE_WORD}`, "iu");
const NAMES_PROGRAM = /^(?!\w+=).*(?:^|[\\/])cli\.ts$/iu;
/** These only show or save what they are given. */
const ONLY_TEXT = words("echo printf write-output write-host grep egrep rg findstr select-string sls cat type head tail less sed awk git gh tee set-content add-content out-file new-item");
/** Node runs a file, and it runs a text only with one of these. With `--test`, the text is the name of a test. */
const runsItsText = ({ words: [program = "", ...args] }: Step): boolean => !ONLY_TEXT.has(program) && !(program === "node" && args.includes("--test")) && (program !== "node" || args.some((arg) => /^(?:-\w*[ep]|--eval|--print)(?:=|$)/u.test(arg)) || args.some((arg) => arg.startsWith("$")));
const settlesTasteInText = (commands: readonly Step[], text: string): boolean =>
  commands.filter(runsItsText).some(({ words: [, ...args], typed }) =>
    TASTE_IN_TEXT.test(args.join(" ")) || (COPY_PROGRAM.test(text) && !typed.some((word) => NAMES_PROGRAM.test(word)) && TASTE_BY_VARIABLE.test(typed.join(" "))));

// --- Which files a shell command changes ------------------------------------------

/** Programs that change every file they name, those that change the first one, and those that change only the last one. */
const CHANGES_ALL = words("rm del erase rd rmdir ri remove-item mv move mi move-item tee unlink");
const CHANGES_FIRST = words("set-content sc add-content ac clear-content clc out-file new-item ni rename-item ren rni");
const CHANGES_LAST = words("cp copy cpi copy-item ln install rsync");
const EDITORS = words("sed perl");
const GIT_CHANGES_FILES = words("apply am checkout restore reset merge pull rebase cherry-pick stash switch revert rm mv");
/** Flags of PowerShell whose value is no file. */
const FLAG_WITH_TEXT = /^-(?:value|encoding|itemtype|type|filter|include|exclude|width|erroraction|ea)$/iu;

function changedByGit(args: readonly string[]): string[] {
  let folder = ".";
  let i = 0;
  for (; args[i]?.startsWith("-"); i++) {
    if (args[i] === "-C") folder = args[++i] ?? folder;
    else if (/^(?:-c|--git-dir|--work-tree)$/u.test(args[i]!)) i++;
  }
  const act = args[i] ?? "";
  // It also removes what a run left in the folder.
  if (act === "clean") return [folder, `${folder}/.*`];
  return GIT_CHANGES_FILES.has(act) ? [folder] : [];
}

/** The words of a command that name a file or folder it writes, moves or removes. It knows the plain ways only. */
function changedBy({ words: [program = "", ...args], writes }: Command): string[] {
  if (program === "git") return [...writes, ...changedByGit(args)];
  const named: string[] = [];
  let destination: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const [, flag, value] = /^(-[a-z]+):?(.*)$/isu.exec(args[i]!) ?? [];
    if (FLAG_WITH_TEXT.test(flag ?? "")) i += value ? 0 : 1;
    else if (/^-destination$/iu.test(flag ?? "")) named.push(destination = value || args[++i] || "");
    else if (/^-(?:literal|file)?path$/iu.test(flag ?? "")) named.push(...(value || args[++i] || "").split(","));
    else if (!args[i]!.startsWith("-")) named.push(...args[i]!.split(","));
  }
  const removes = program === "find" && args.some((arg) => arg === "-delete" || arg === "rm");
  if (CHANGES_ALL.has(program) || removes) return [...writes, ...named];
  if (CHANGES_FIRST.has(program)) return [...writes, ...named.slice(0, 1)];
  if (CHANGES_LAST.has(program)) return [...writes, destination ?? named.at(-1) ?? "."];
  // The first word of an editor is its script.
  const edits = EDITORS.has(program) && args.some((arg) => /^(?:-\w*i|--in-place)/u.test(arg));
  return edits ? [...writes, ...named.slice(1)] : writes;
}

// --- Paths --------------------------------------------------------------------

/** The path and the folders above it. No real file is 200 folders deep, and a hook that takes too long is not asked at all. */
function parentsOf(path: string): string[] {
  const found = [path];
  for (let next = dirname(path); next !== found.at(-1); next = dirname(next)) found.push(next);
  return found.slice(-200);
}

function isPackage(folder: string): boolean {
  if (basename(dirname(folder)).toLowerCase() === "launch") return true;
  try {
    const meta = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    return Boolean(meta.product && meta.niche);
  } catch {
    return false;
  }
}

/** True for every checkout of this plugin, not only for the installed copy that runs this hook. */
const isPlugin = (folder: string): boolean => existsSync(join(folder, LIST_FILE)) && existsSync(join(folder, ".claude-plugin", "plugin.json"));

/** The path inside the nearest folder of this kind, written as `a/b`, or null when it is in none. */
function inside(isKind: (folder: string) => boolean, path: string): string | null {
  const folder = parentsOf(path).find(isKind);
  return folder === undefined ? null : below(folder, path)!.replaceAll(sep, "/");
}

/** Looks each folder up once, so that a command with a thousand files is still judged in time. */
function once(isKind: (folder: string) => boolean): (folder: string) => boolean {
  const known = new Map<string, boolean>();
  return (folder) => known.get(folder) ?? (known.set(folder, isKind(folder)), known.get(folder)!);
}

/** Everything that decides what the copy engine says about a text, and what keeps an agent from approving one. A test holds this against what its gates import. */
export const JUDGES_COPY = /^(?:copy|channels|hooks|protected\.json|skills\/copy-[^/]+|src\/(?:addresses|asset-text|canonical|channel-rules|figures|hook|host|layers|ledger|parallel|paths|protected|reviewers|rules\/days|schema|seal|shell|signature|store|text|workspace)\.ts)(?:\/|$)/iu;
/** The copy engine writes its records. A person changes a text there and nothing else does. */
const COPY_JOBS = /[\\/]copy-jobs(?:[\\/]|$)/iu;
const PACKAGE_LOG = /^(?:decisions\.tsv|check\.json|(?:reviews\/log|(?:results\/)?sources\/log|results\/outcomes)\.jsonl)$/iu;
/** What a run makes in its own project folder. That folder can be a checkout of the plugin. */
const WORK = /^(?:proposals|launch)[\\/]./iu;
/** This plugin's own tools check their input themselves. */
const OWN_TOOLS = /^mcp__plugin_gtm-stack_/u;

/** Whether a search from `start` for the glob `rest` would look inside the folder. */
function reaches(folder: string, start: string, rest: string): boolean {
  if (below(folder, start) !== null) return true;
  const way = below(start, folder);
  return way !== null && existsSync(folder) && (rest.includes("**") || rest.split(/[\\/]/u).length > way.split(sep).length);
}

/** In `//?/C:/x` the question mark is no wildcard, and a dot in its place means the same. */
const withoutQuestionMark = (path: string): string => path.replace(/^[\\/][\\/?]\?(?=[\\/])/u, "//.");

/** A word of a command as a path: the folder before its first wildcard, and the names after that. */
type Named = { word: string; place: string; pattern: string[] };

/** A set in brackets counts as any one character. */
function fits(name: string, pattern: string): boolean {
  const source = pattern.replace(/\[[^\]]+\]/gu, "?").replace(/[.+^${}()|[\]\\]/gu, "\\$&").replace(/\*+/gu, ".*").replaceAll("?", ".");
  return new RegExp(`^${source}$`, WINDOWS ? "isu" : "su").test(name);
}

/** Whether the word can name the path or something in it. In Bash, a wildcard hides names that start with a dot. */
function canName({ place, pattern }: Named, path: string, hidesDots: boolean): boolean {
  if (below(path, place) !== null) return true;
  const names = pattern.length ? below(place, path)?.split(sep) : undefined;
  return names !== undefined && names.length <= pattern.length
    && names.every((name, i) => !(hidesDots && name.startsWith(".") && !pattern[i]!.startsWith(".")) && fits(name, pattern[i]!));
}

// --- The decision ----------------------------------------------------------------

const ONLY_OWNER_JUDGES = "Only the owner chooses, changes, compares or approves copy, so give them the command to run in their own terminal.";
const HOME_VARIABLE = /\$(?:env:)?(?:HOME|USERPROFILE)(?!\w)|\$\{(?:env:)?(?:HOME|USERPROFILE)\}|%USERPROFILE%/giu;

/** Whether this call is refused or put to the owner, or null when it may go on. */
export function decide(call: Call, setting: Setting): Decision | null {
  const outward: string[] = [];
  const refused = refusal(call, setting, (what) => void outward.push(what));
  if (refused) return { decision: "deny", reason: refused };
  return outward.length ? { decision: "ask", reason: `The launch in this folder is signed, so check that your signature covers this: ${outward[0]}.` } : null;
}

/** Why this call is refused. `tellOwner` gets what acts outward after the owner has signed. */
function refusal({ tool_name: tool, tool_input: input, cwd }: Call, { home, projectDir }: Setting, tellOwner: (what: string) => void): string | null {
  const at = (path: string, from = cwd): string => locate(withoutQuestionMark(path), from, home);
  const privateFolder = at(join(home, PRIVATE_FOLDER));
  const text = (key: string): string | undefined => (typeof input[key] === "string" ? input[key] : undefined);
  /** The run that this call belongs to. An open one counts before a signed one. */
  const findRun = (): Run | undefined => {
    const runs = [cwd, projectDir].flatMap((from) => (from ? parentsOf(resolve(from)) : []))
      .flatMap((folder): Run[] => { const state = runIn(folder); return state ? [{ folder, state }] : []; });
    return runs.find(({ state }) => state === "open") ?? runs[0];
  };
  /** An outward action is refused in an open run and put to the owner in a signed one. */
  const outwardIn = (run: Run | undefined, what: string, refused: string): string | null => {
    if (run?.state === "open") return refused;
    if (run) tellOwner(what);
    return null;
  };

  const [isAnyPackage, isAnyPlugin] = [once(isPackage), once(isPlugin)];
  /** The one rule for every way to write, move or remove a file. `named` is how the agent wrote the path. */
  const refuseWrite = (named: string, path: string, run: Run | undefined): string | null => {
    if (isPrivate(privateFolder, path)) return `Agents may not write to ~/${PRIVATE_FOLDER}, because it holds the owner's trusted key and held-out tests.`;
    // Before anything looks at the disk, because a look at a network path already contacts that computer.
    if (run && isElsewhere(path) && ![run.folder, projectDir].some((folder) => folder && below(at(folder), path) !== null)) {
      const refused = outwardIn(run, `it puts ${named} on another computer`, `During a run, only the owner puts files on another computer, so save ${named} in the project folder and put the copy in the release run sheet.`);
      if (refused) return refused;
    }
    const inPackage = inside(isAnyPackage, path);
    const inPlugin = inside(isAnyPlugin, path);
    if (/\.json\.sig$/iu.test(path) || (inPackage && /\.sig$/iu.test(path))) return `Only the owner may make a signature, so ask them to sign instead of writing ${named}.`;
    if (inPackage && /^approvals(?:\/|$)/iu.test(inPackage)) return `Only the gtm programs may change ${named}, so prepare a new approval with gtm_propose, which also clears away the old one.`;
    if (COPY_JOBS.test(path)) return `Only the copy engine and the owner write in copy-jobs, so keep ${named} in another folder.`;
    if (PACKAGE_LOG.test(inPackage ?? "") || /^evals\/registry\.jsonl$/iu.test(inPlugin ?? "")) return `Only the gtm programs may write ${named}, so use the gtm command that records this entry.`;
    if (JUDGES_COPY.test(inPlugin ?? "") && inside(isAnyPlugin, at(projectDir ?? cwd)) === null) {
      return `${named} belongs to the copy engine, and agents do not change what judges their texts, so propose the change with copy propose.`;
    }
    if (!run) return null;
    if (path === at(join(run.folder, RUN_FILE))) return "Only the owner ends a run, so tell them the work is done instead of changing the run file.";
    if (run.state === "open" && inPlugin !== null && !WORK.test(below(at(run.folder), path) ?? "")) return `${named} belongs to the plugin, which stays as it is during a run, so write the change you suggest in proposals/ in the project folder.`;
    return null;
  };
  const NO_READING = `Agents may not read ~/${PRIVATE_FOLDER}, because it holds the owner's trusted key and held-out tests, so use a path outside it.`;

  if (WRITE_TOOLS.has(tool)) {
    const named = text("file_path") ?? text("notebook_path");
    return named ? refuseWrite(named, at(named), findRun()) : null;
  }

  if (tool === "Read" || tool === "Grep" || tool === "Glob") {
    const pattern = tool === "Glob" ? withoutQuestionMark(text("pattern") ?? "") : "";
    // The part of a glob before its first wildcard is an ordinary folder.
    const fixed = /[*?[{]/u.test(pattern) ? /^[^*?[{]*[\\/]/u.exec(pattern)?.[0] ?? "" : pattern;
    const start = tool === "Read" ? text("file_path") : at(fixed || ".", at(text("path") ?? "."));
    if (start === undefined) return null;
    const path = at(start);
    return isPrivate(privateFolder, path) || reaches(privateFolder, path, tool === "Grep" ? "**" : pattern.slice(fixed.length)) ? NO_READING : null;
  }

  const refuseCommand = (powershell: boolean): string | null => {
    const command = text("command")?.replace(HOME_VARIABLE, "~");
    if (!command) return null;
    const run = findRun();
    const runFile = run && at(join(run.folder, RUN_FILE));
    // PowerShell reads a backslash as a slash on Linux and macOS too. In Bash it stays part of the name.
    const asPath = (word: string): string => (powershell && !WINDOWS ? word.replaceAll("\\", "/") : word);
    const isPrivateWord = (named: Named): boolean => isPrivate(privateFolder, named.place) || canName(named, privateFolder, !powershell);
    const commands = commandsIn(command, powershell);
    const refused = `Commands may not touch ~/${PRIVATE_FOLDER}, because it holds the owner's trusted key and held-out tests.`;
    if (PRIVATE_NAME.test(command)) return refused;

    // The folder each level of subshells is in. `cd` in a subshell ends with it.
    const folders = [at(text("cwd") ?? ".")];
    for (const step of commands) {
      folders.length = Math.min(folders.length, step.depth + 1);
      while (folders.length <= step.depth) folders.push(folders.at(-1)!);
      const from = folders.at(-1)!;
      const name = (word: string): Named => {
        const plain = withoutQuestionMark(asPath(word));
        const fixed = /[*?[]/u.test(plain) ? /^[^*?[]*[\\/]/u.exec(plain)?.[0] ?? "" : plain;
        return { word: word.replace(/\s+/gu, " "), place: at(fixed || ".", from), pattern: plain.slice(fixed.length).split(/[\\/]/u).filter(Boolean) };
      };
      const [program = "", ...args] = step.words;
      const parts = new Set([...args, ...step.writes].flatMap((word) => [word, ...(word.length < 4096 ? word.split(/[=@,]|^-\w+:/u) : [])]).filter(Boolean));
      if ([...parts].some((part) => isPrivateWord(name(part)))) return refused;
      for (const changed of changedBy(step).map(name)) {
        const reason = refuseWrite(changed.word, changed.place, run);
        if (reason) return reason;
        if (runFile && canName(changed, runFile, !powershell && program !== "find")) {
          return `${changed.word} includes the run file, and only the owner ends a run, so name the other files one by one.`;
        }
      }
      if (settlesTaste(step.words, (word) => name(word).place)) return ONLY_OWNER_JUDGES;
      if (signs(step.words, (word) => name(word).place)) return "Only the owner sets up the key, signs, or settles a proposal, so give them the command to run in their own terminal.";
      if (run && isOwnerCommand(step.words, (word) => name(word).place)) return "Only the owner ends a run, seals the protected list or changes the setup, so give them the command to run.";
      if (/^(?:cd|chdir|pushd|sl|set-location|push-location)$/u.test(program)) {
        const to = args.find((arg) => !arg.startsWith("-"));
        // A folder that only the running shell knows stays unknown.
        if (to && !/^_(?:$|[\\/])|\$/u.test(to)) folders[step.depth] = at(asPath(to), from);
      }
    }

    const programs = commands.map(({ words }) => words);
    if (settlesTasteInText(commands, command)) return ONLY_OWNER_JUDGES;
    if (programs.some(usesKey) && (run || /gtm-(?:approval|protected|result|copy)|approval[^\s\\/]*[\\/]?[^\s\\/]*\.json|protected\.(?:lock|json)|approver/iu.test(command))) {
      return "Only the owner may sign or load their key, so give them the command to run in their own terminal.";
    }
    const outward = programs.find(isOutwardCommand);
    return outward ? outwardIn(run, `the command ${outward.join(" ").replace(/\s+/gu, " ").slice(0, 200)}`, "During a run, only the owner may publish, send, buy or deploy, so put this command in the release run sheet for them.") : null;
  };
  if (SHELL_TOOLS.has(tool)) return refuseCommand(tool === "PowerShell");
  if (OWN_TOOLS.test(tool)) return null;

  if (tool.startsWith("mcp__")) {
    const name = nameOf(tool);
    const run = findRun();
    for (const [label, named] of pathsIn(input)) {
      const isChanged = changesFiles(name) && (!ONLY_READ.test(label) || name.some((word) => /^(?:move|rename)$/u.test(word)));
      const reason = isChanged ? refuseWrite(named, at(named), run) : isPrivate(privateFolder, at(named)) ? NO_READING : null;
      if (reason) return reason;
    }
    // Which shell such a server uses is not known. On Windows a backslash is part of a path in nearly all of them.
    const reason = refuseCommand(WINDOWS);
    if (reason) return reason;
  }
  if (!isOutwardTool(tool)) return null;
  return outwardIn(findRun(), `a call of ${tool}`, `During a run, only the owner may publish, send, buy or deploy, so put this step in the release run sheet instead of calling ${tool}.`);
}

/** Input that is not a tool call, or any fault in here, lets the call go on. A hook must not stop a session. */
function main(): void {
  try {
    const call = JSON.parse(readFileSync(0, "utf8")) as Call;
    const answer = decide(call, { home: homedir(), projectDir: process.env.CLAUDE_PROJECT_DIR });
    if (!answer) return;
    const hookSpecificOutput = { hookEventName: "PreToolUse", permissionDecision: answer.decision, permissionDecisionReason: answer.reason };
    process.stdout.write(JSON.stringify({ hookSpecificOutput }));
  } catch {
    // Stay silent.
  }
}

if (basename(process.argv[1] ?? "") === "hook.ts") main();
