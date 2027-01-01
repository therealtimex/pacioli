/**
 * Issues 359 and 360: the oldest Pacioli that may open a company file, raised
 * by what an older one would ignore (backend/database/neededVersion.ts reads
 * it before the file is opened).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { MIN_APP_VERSION, RUNNING } from 'utils/appVersion';
import { Version } from 'utils/version';

/**
 * Issue 404: the release that knows a goods return's own entry for the
 * difference to the average cost. An older one would read it as a bill's.
 */
export const STOCK_REST_NEED = '0.4.68';

/**
 * Issue 379: the release that reads `never` of a goods return, first in, first
 * out, also as units that a debit note took off their bill, and a part of a
 * bill on goods sold where none, or too little room, was left in stock.
 */
export const OFF_BILL_NEED = '0.4.70';

/**
 * Issue 379: the release that knows a debit note waiting for goods at its own
 * price, beside others that went back without a bill.
 */
export const NOTE_WAITS_NEED = '0.4.72';

/**
 * Issue 379: the release that takes goods back at their own price where only
 * the goods that debit notes named tell it. An older one would go on at the
 * receipt's average.
 */
export const BY_NOTES_NEED = '0.4.74';

/**
 * Issue 379: the release that gives a receipt's units to a bill's lines by
 * their price, at average cost. An older one would read them in the lines'
 * order, and go on from there. Issue 421: and the first one that puts the VAT
 * of the goods that came on them, when the bill has goods still to come.
 */
export const BY_PRICE_NEED = '0.4.76';

/**
 * Issue 420: the release that knows a payment's rounding difference. An older
 * one would count it as money on account, and one with a write-off as posted
 * wrongly.
 */
export const WHOLE_CENT_NEED = '0.4.77';

/**
 * Issue 426: the release that knows a goods return at the average of its own
 * place. An older one would read it at the average of all.
 */
export const INSTEAD_NEED = '0.4.78';

/**
 * Issue 434: the release that puts the VAT or the discount of a bill in dollars
 * on goods that came at its price, rounded. An older one finds no such price,
 * and would read those goods as if nothing had moved.
 */
export const FOREIGN_BILL_NEED = '0.4.82';

/**
 * Issue 437: the release that compares a bill's price as entered. An older one
 * rounds it, finds no price of the receipt for it, and reads the bill's goods as
 * if their VAT had stayed on goods received, not yet invoiced.
 */
export const ENTERED_PRICE_NEED = '0.4.82';

/**
 * Issue 425: the release that leaves goods out of a bill's count that went back
 * before it and by its prices aren't on it. An older one would count them as
 * delivered, and read the bill's VAT and its receipt for the rest that way.
 */
export const LEFT_OFF_NEED = '0.4.90';

/** The newest of all of them: a new one joins the list. */
export const LAST_NEED = [
  STOCK_REST_NEED,
  OFF_BILL_NEED,
  NOTE_WAITS_NEED,
  BY_NOTES_NEED,
  BY_PRICE_NEED,
  WHOLE_CENT_NEED,
  INSTEAD_NEED,
  FOREIGN_BILL_NEED,
  ENTERED_PRICE_NEED,
  LEFT_OFF_NEED,
].reduce((a, b) => (Version.gt(b, a) ? b : a));

async function neededNow(fyo: Fyo): Promise<string> {
  const rows = await fyo.db.getSingleValues({
    fieldname: MIN_APP_VERSION,
    parent: ModelNameEnum.SystemSettings,
  });
  return rows[0]?.value ? String(rows[0].value) : '0.0.0';
}

/** Whether nothing older than `release` opens the file now. */
export async function alreadyNeeds(fyo: Fyo, release: string) {
  return !Version.gt(release, await neededNow(fyo));
}

/** Before the release is numbered, this very version has to open it again. */
const asNumbered = (release: string) =>
  Version.gt(release, RUNNING) ? RUNNING : release;

/** What `needVersion` would raise it to; null: it needs that already. */
export async function wouldNeed(fyo: Fyo, release: string) {
  const needs = asNumbered(release);
  return Version.gt(needs, await neededNow(fyo)) ? needs : null;
}

/** The version that `release` brought it to, while no other raised it since. */
export async function needsJust(fyo: Fyo, release: string) {
  const needs = asNumbered(release);
  return (await neededNow(fyo)) === needs ? needs : null;
}

/** Never lowered: what was decided under the newer rules stays. */
export async function needVersion(fyo: Fyo, release: string): Promise<void> {
  const needs = await wouldNeed(fyo, release);
  if (!needs) return;
  await fyo.db.update(ModelNameEnum.SystemSettings, {
    [MIN_APP_VERSION]: needs,
  });
  await fyo.singles.SystemSettings?.set(MIN_APP_VERSION, needs);
}
