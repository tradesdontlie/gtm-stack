import { domainToUnicode } from "node:url";
import { decodeEntities } from "./text.ts";

/** A place on the web or a mailbox. Two ways to write the same place are equal. `rest` is what chooses the content of a page, such as `v=123`. A page without encryption is a place of its own. */
export type Place = { page: string; rest: string };

/** Stands for the page that the text will be on. Nobody knows its address yet. */
const HERE = "https://this-text.invalid/";
/** Marks the page of an address that starts with `http:`. Anybody on the way can change what it shows. */
export const OPEN = "http:";
/** They tell the owner where a visitor came from, and change nothing for the visitor. */
const TRACKING = /^(?:utm_[a-z]+|gclid|fbclid|msclkid|mc_[ce]id)$/u;

/** Null when nobody can say where it leads: a path without a site, another scheme, or a name before an `@` that hides the site. */
export function placeOf(target: string, base = HERE): Place | null {
  // First alone, as a mail program reads it: `https:shop.example` is an address there, and a path on a page.
  const url = URL.parse(target) ?? URL.parse(target, base);
  if (url?.protocol === "mailto:") {
    const others = [...url.searchParams.keys()].some((key) => /^(?:to|b?cc)$/iu.test(key));
    return !others && /^[^\s@,;%]+@[^\s@,;%]+$/u.test(url.pathname) ? { page: `mailto:${url.pathname.toLowerCase()}`, rest: "" } : null;
  }
  if (!url || !/^https?:$/u.test(url.protocol) || url.username || url.password || url.origin === new URL(HERE).origin) return null;
  const query = [...url.searchParams].filter(([key]) => !TRACKING.test(key)).map((pair) => pair.join("=")).sort().join("&");
  // `#prices` jumps to a part of the page. Anything longer can choose what an app shows.
  const jump = /^(?:#[\w-]*)?$/u.test(url.hash) ? "" : url.hash;
  return { page: `${url.protocol === "http:" ? OPEN : ""}${url.host.replace(/^www\./u, "")}${url.pathname.replace(/\/+$/u, "")}`, rest: `${query}${jump}` };
}

// --- Finding them in a text ---------------------------------------------------

const LABEL = String.raw`[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?\.`;
/** A quotation mark ends an address, unless an `@` behind it makes all before it a user name. */
const PATH = String.raw`[^\s<>"'\x60|]*(?:["'\x60|][^\s<>]*@[^\s<>]*)?`;
/** Endings that make a site out of two words with a dot. Any other ending needs `www.` before it or a path behind it, so that `notes.md` is a file. */
const ENDINGS = "com|net|org|io|co|ai|app|dev|gg|edu|gov|info|biz|shop|store|cloud|tax|tech|online|site|software|xyz|tv|ly|us|uk|ca|au|de|at|ch|eu|fr|nl|es|me|example";
const PLAIN = new RegExp([
  String.raw`(?<![\p{L}\p{N}])[a-z][a-z0-9+.-]*:\/\/${PATH}`,
  String.raw`[\p{L}\p{N}._%+-]+@(?:${LABEL})+\p{L}{2,}`,
  String.raw`(?<![\p{L}\p{N}@_.-])(?:www\.(?:${LABEL})+\p{L}{2,}|(?<=\/\/)(?:${LABEL})+\p{L}{2,}|(?:${LABEL})+(?:(?:${ENDINGS})(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])|\p{L}{2,}(?=(?::\d+)?\/[^\s/])))(?::\d+)?(?:[/?#]${PATH})?`,
].join("|"), "giu");
/** The address without the marks of the sentence around it. A bracket that opened in the address belongs to it. */
function trimmed(address: string): string {
  const end = /[.,;:!?)\]*_~\\'"]$/u;
  let rest = address;
  while (end.test(rest) && !(rest.endsWith(")") && rest.split("(").length >= rest.split(")").length)) rest = rest.slice(0, -1);
  return rest;
}
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF\u00AD]/gu;

/** Addresses that a reader or a mail program would recognize in running text. */
const inWords = (text: string): string[] => [...decodeEntities(text).replace(INVISIBLE, "").matchAll(PLAIN)].map(([found]) => {
  const address = trimmed(found);
  return /^[a-z][a-z0-9+.-]*:\/\//iu.test(address) ? address : address.includes("@") && !/[/?#]/u.test(address) ? `mailto:${address}` : `https://${address}`;
});

const TARGET = /(?<![\p{L}\p{N}-])((?:data-)?(?:href|src|srcset)|action|formaction|poster|background)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/giu;
/** Read anywhere in the text, because a `>` in a title seems to end the tag. */
const inTags = (text: string): string[] => [...text.matchAll(TARGET)].flatMap(([, name, ...values]) => {
  const value = decodeEntities(values.find((one) => one !== undefined) ?? "");
  return name!.toLowerCase().endsWith("srcset") ? value.split(",").map((one) => one.trim().split(/\s+/u)[0]!) : [value];
});

const MARKDOWN = /\]\(\s*(<[^>\n]*>|(?:[^()\s]|\([^()\s]*\))+)|^[ \t]{0,3}\[[^\]\n]+\]:[ \t]*(<[^>\n]*>|\S+)/gmu;
const inMarkdown = (text: string): string[] => [...text.matchAll(MARKDOWN)].map(([, link, definition]) =>
  decodeEntities((link ?? definition)!.replace(/^<|>$/gu, "").replace(/\\([!-/:-@[-`{-~])/gu, "$1")));

/** The names of the languages in a page. Nobody can click them. */
const NAMESPACE = /<!doctype[^>]*>|\bxmlns(?::\w+)?=(?:"[^"]*"|'[^']*')/giu;

/** Where a reader of this Markdown or HTML can end up: each target of a link, a picture or a form, and each address in the words. A jump within the text is left out. */
export function addressesIn(text: string): string[] {
  const whole = text.replace(NAMESPACE, " ");
  return [...new Set([...inTags(whole), ...inMarkdown(whole), ...inWords(whole)].map((one) => one.trim()))].filter((one) => one !== "" && !/^#[\w-]*$/u.test(one));
}

// --- Finding them in a source ---------------------------------------------------

const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
/** In the data of a page a slash can stand as `\\/` and an ampersand as `\\u0026`. */
const unescaped = (text: string): string =>
  decodeEntities(text.replaceAll("\\/", "/").replace(/\\u([0-9a-f]{4})/giu, (_, code: string) => String.fromCharCode(parseInt(code, 16))));
const hostOf = ({ page }: Place): string => page.replace(/^(?:mailto:[^@]*@|http:)/u, "").replace(/[:/].*$/u, "");

/**
 * The places on the sites of `wanted` that a source shows, also in its data. A saved page can have a million characters of code,
 * so this looks only around the names of those sites. `base` is the address of a saved page, for its links without a site.
 */
export function placesIn(source: string, wanted: readonly Place[], base?: string): Place[] {
  const hosts = new Set(wanted.map(hostOf));
  const names = [...new Set([...hosts].flatMap((host) => [host, domainToUnicode(host)]))].filter(Boolean).map(literal);
  const text = source.replace(/<!--[\s\S]*?-->/gu, " ");
  const found = [...text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}_.-])(http:\\?\/\\?\/)?(?:([\p{L}\p{N}._%+-]{1,64})@)?(?:www\.)?(?:${names.join("|")})(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])([^\s<>"'\x60|]*)`, "giu"))].flatMap(([whole, open = "", mailbox, tail]) => {
    const site = whole.slice(open.length, whole.length - tail!.length);
    if (mailbox) return [`mailto:${site}`];
    const [path = ""] = /^(?::\d+)?(?:[/?#].*)?/u.exec(unescaped(tail!)) ?? [];
    // In a table a comma ends the address. In a page it can belong to it.
    return [path, path.replace(/[,;].*$/u, "")].map((one) => trimmed(`${open ? "http" : "https"}://${site}${one}`));
  });
  const here = base === undefined ? undefined : placeOf(base);
  const onSite = here && hosts.has(hostOf(here)) ? [...inTags(text), ...[...text.matchAll(/["']((?:\.{0,2}\/|\\\/)[^\s"'<>]*)["']/gu)].map(([, path]) => unescaped(path!))] : [];
  return [...new Set([...found, ...onSite])].flatMap((one) => placeOf(one.trim(), base) ?? []);
}
