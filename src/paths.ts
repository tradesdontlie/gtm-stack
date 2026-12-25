import { existsSync, lstatSync, readFileSync, readlinkSync, realpathSync } from "node:fs";
import { homedir, hostname, networkInterfaces } from "node:os";
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from "node:path";

/** Marks a folder in which a launch is being worked on. `approvedUntil` stands in it from the owner's yes on. */
export const RUN_FILE = ".gtm-run.json";
/** In an open run the hook refuses outward actions. In an approved one it asks the owner, until the approval runs out. After a job without an approval, such as one text, it asks them for a while too. */
export type RunState = "open" | "approved" | "asks";
/** The run of a folder. A file that does not say clearly until when the owner is asked belongs to an open run. */
export function runIn(folder: string): RunState | null {
  const file = join(folder, RUN_FILE);
  if (!existsSync(file)) return null;
  try {
    const { approvedUntil, asksUntil } = JSON.parse(readFileSync(file, "utf8")) as { approvedUntil?: unknown; asksUntil?: unknown };
    const end = approvedUntil ?? asksUntil;
    const until = typeof end === "string" ? Date.parse(end) : NaN;
    return Number.isNaN(until) ? "open" : until <= Date.now() ? null : approvedUntil === undefined ? "asks" : "approved";
  } catch {
    return "open";
  }
}
export const PRIVATE_FOLDER = ".gtm-stack";
/** Names the files of the plugin that only the owner changes. */
export const LIST_FILE = "protected.json";
export const WINDOWS = process.platform === "win32";

/** The private folder's name wherever it stands in a text. */
export const PRIVATE_NAME = /(?<![\w-])\.gtm-stack(?![\w-])/iu;
/** The short names that Windows gives such a folder. Another folder can have one too. */
const SHORT_PRIVATE_NAME = /\\gt(?:m-st|[\da-f]{4})~\d(?=\\|$)/iu;

/** Windows ignores dots and spaces at the end of a name, and what follows a colon names a stream of the same file. */
const plainName = (name: string): string => (/^\.\.?$/u.test(name) ? name : name.replace(/:.*$/su, "").replace(/[. ]+$/u, ""));

/** Undoes the ways to write a Windows path that only change how it looks: `/c/x`, `//?/C:/x`, `\\?\UNC\host\x`, `x::$DATA`. */
function plainWindowsPath(path: string): string {
  const text = path
    .replace(/^\/(?:(?:proc\/)?cygdrive\/|mnt\/)?([a-z])(?=\/|$)/iu, "$1:/")
    .replaceAll("/", "\\")
    .replace(/^\\(?:\\[?.]|\?\?)\\(?:\.?\\)*(?=[a-z]:)/iu, "")
    .replace(/^\\\\[?.]\\+UNC\\+/iu, "\\\\");
  const drive = /^[a-z]:/iu.exec(text)?.[0] ?? "";
  return drive + text.slice(drive.length).split("\\").map(plainName).join("\\");
}

function isThisMachine(host: string): boolean {
  const v6 = /^(.+)\.ipv6-literal\.net$/iu.exec(host)?.[1]?.replace(/s.*$/iu, "").replaceAll("-", ":");
  // The URL parser writes every form of an address in one way, so that `127.1` becomes `127.0.0.1`.
  const name = (URL.parse(`http://${v6 ? `[${v6}]` : host}`)?.hostname ?? host.toLowerCase()).replace(/^\[|\]$/gu, "");
  const mine = Object.values(networkInterfaces()).flatMap((cards) => cards?.map((card) => card.address) ?? []);
  return name.startsWith("127.") || ["localhost", ...mine].includes(name) || name.split(".")[0] === hostname().split(".")[0]!.toLowerCase();
}

/** Gives `C:\x` for `\\localhost\C$\x`, and for a drive as the Linux system on this machine sees it. */
const onDrive = (path: string): string =>
  path
    .replace(/^\\\\([^\\]+)\\([a-z])\$(?:\\|$)/iu, (share, host: string, drive: string) => (isThisMachine(host) ? `${drive}:\\` : share))
    .replace(/^\\\\wsl(?:\$|\.localhost)\\[^\\]+\\mnt\\([a-z])(?:\\|$)/iu, "$1:\\");

const absolute = (from: string, path: string): string => (WINDOWS ? onDrive(resolve(from, plainWindowsPath(path))) : resolve(from, path));

/** A located path that has no place on a drive of this machine: it is on another computer, or a device. */
export const isElsewhere = (path: string): boolean => path.startsWith("\\\\");

/** Where this one path really is, or where a link leads whose target does not exist yet. Null when there is nothing. */
function target(path: string): string | null {
  try {
    return absolute(path, realpathSync.native(path));
  } catch {
    try {
      return absolute(dirname(path), readlinkSync(path));
    } catch {
      return null;
    }
  }
}

function exists(path: string): boolean {
  try {
    return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
  } catch {
    return false;
  }
}

function followLinks(path: string, hops = 40): string {
  // Touching a network path sends this account's credentials to that server. A volume with its ID as its name is local.
  if (hops === 0 || (isElsewhere(path) && !/^\\\\[?.]\\Volume\{/iu.test(path))) return path;
  // From the top, so that the walk ends at the first name that does not exist, however long the rest is.
  let known = parse(path).root;
  const names = path.slice(known.length).split(sep);
  while (names.length && exists(join(known, names[0]!))) known = join(known, names.shift()!);
  const real = target(known);
  const whole = real === null ? path : join(real, ...names);
  return whole === path ? path : followLinks(whole, hops - 1);
}

/**
 * The one real place a path names, whichever way it is written. Every decision about a path is made on this form.
 * Understands `~`, `..`, links, Git Bash's `/c/` and the other Windows spellings. The file need not exist.
 */
export const locate = (path: string, from = process.cwd(), home = homedir()): string =>
  followLinks(absolute(from, path.replace(/^~(?=[\\/]|$)/u, () => home)));

/** The path below `folder`, `""` for the folder itself, or null when it is outside. Ignores case on Windows. */
export function below(folder: string, path: string): string | null {
  const rest = relative(folder, path);
  return rest === ".." || rest.startsWith(`..${sep}`) || isAbsolute(rest) ? null : rest;
}

/** The root of the device names, from which every drive can be reached. Nobody writes it by accident. */
const isDeviceRoot = (path: string): boolean => /^\\\\[?.]\\GLOBAL(?:ROOT)?(?:\\|$)/iu.test(path);

/** Whether a located path is in the owner's private folder, or could be. On another computer only the folder's name can tell. */
export const isPrivate = (privateFolder: string, path: string): boolean =>
  below(privateFolder, path) !== null || isDeviceRoot(path) || (isElsewhere(path) && (PRIVATE_NAME.test(path) || SHORT_PRIVATE_NAME.test(path)));
