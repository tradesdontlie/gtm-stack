import { addressesIn, OPEN, placeOf, placesIn, type Place } from "../addresses.ts";
import { publishable } from "../asset-text.ts";
import { sha256 } from "../canonical.ts";
import type { Package } from "../types.ts";
import type { Facts, Rule } from "./facts.ts";

/** How anybody knows where an address leads. `seen` means that a saved page shows it and nobody opened it. */
export type Known = { by: "opened" } | { by: "supplied"; file: string } | { by: "seen"; on: string };
/** An address that a buyer can follow, and the texts that have it. */
export type LeadsTo = { address: string; assets: string[]; known: Known | null };

/** The strongest reason to know each place comes first, so the first one stays. */
function knownPlaces({ sources, read }: Package, wanted: readonly Place[]): (place: Place) => Known | null {
  const known = new Map<string, Known>();
  const learn = ({ page, rest }: Place, how: Known): void => {
    // Whoever shows `http:` may be given `https:`, and never the other way round.
    for (const one of new Set([page, page.replace(OPEN, "")])) for (const key of [one, `${one} ${rest}`]) if (!known.has(key)) known.set(key, how);
  };
  // A file that was changed after it was saved shows nothing. Neither does an error page.
  const records = sources.filter((entry) => entry.kind === "source").filter(({ file, sha256: saved, ...record }) => {
    const bytes = read(file);
    return bytes !== null && sha256(bytes) === saved && (record.origin === "operator-supplied" || (record.status >= 200 && record.status <= 299));
  });
  const text = (file: string): string => new TextDecoder().decode(read(file)!);
  for (const record of records) {
    if (record.origin === "operator-supplied") for (const place of placesIn(text(record.file), wanted)) learn(place, { by: "supplied", file: record.file });
  }
  for (const record of records) {
    if (record.origin === "captured") for (const address of [record.url, record.finalUrl]) learn(placeOf(address)!, { by: "opened" });
  }
  for (const record of records) {
    if (record.origin === "captured") for (const place of placesIn(text(record.file), wanted, record.finalUrl)) learn(place, { by: "seen", on: record.finalUrl });
  }
  return ({ page, rest }) => known.get(rest ? `${page} ${rest}` : page) ?? null;
}

/** Every address in the texts as they go out. A marker in the middle of an address is gone by then. A blank leads nowhere yet, like a jump within the text. */
export function leadsTo({ pkg, assets }: Pick<Facts, "pkg"> & { assets: readonly { asset: { id: string }; text: string | null }[] }): LeadsTo[] {
  const found = assets.flatMap(({ asset, text }) => addressesIn(publishable(text ?? "", "#blank")).filter((address) => !/^\w+:#blank/u.test(address)).map((address) => ({ address, place: placeOf(address), id: asset.id })));
  if (!found.length) return [];
  const known = knownPlaces(pkg, found.flatMap(({ place }) => place ?? []));
  return [...Map.groupBy(found, ({ address, place }) => (place ? `${place.page} ${place.rest}` : address)).values()].map((uses) => {
    const { address, place } = uses[0]!;
    return { address, assets: [...new Set(uses.map(({ id }) => id))], known: place && known(place) };
  });
}

/** A wrong address sends a buyer nowhere, or to a stranger. No reader of the text can see that, so somebody must have opened the page or read the address. */
export const assetLinks: Rule = (facts) => leadsTo(facts).filter(({ known }) => !known).flatMap(({ address, assets }) => assets.map((id) => ({
  where: `asset:${id}`,
  message: placeOf(address)
    ? `The address ${address} stands on no saved page and in no file of the owner, so nobody knows where it leads. Open it with gtm_capture and save the text again, or write a blank such as {fill:the signup link}.`
    : `Nobody can tell where the link ${address} leads. Write the whole address of a web page, starting with https://, or of a mailbox.`,
})));
