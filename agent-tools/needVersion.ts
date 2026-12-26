/**
 * Issues 359 and 360: the oldest Pacioli that may open a company file, raised
 * by what an older one would ignore (backend/database/neededVersion.ts reads
 * it before the file is opened).
 */
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { Version } from 'utils/version';

/**
 * The release that brings the passkeys: 0.4.55 to 0.4.58 know the rules and
 * would take a decision without one. A test asks the changelog (testPasskeyTables360).
 */
export const PASSKEYS_NEED = '0.4.59';

/**
 * Issue 378: the release whose rules count foreign documents at the books'
 * rate (ruleRatesOnce.ts). A test asks the changelog (testRatesOnce378).
 */
export const RATES_NEED = '0.4.61';

/**
 * Issue 376: the release that knows a company file marked as a copy. An older
 * one would send its e-invoices. A test asks the changelog (testCompanyCopy376).
 */
export const COPY_NEED = '0.4.63';

/**
 * Issue 361: the release that keeps the record of ledger and stock rows. An
 * older one would post without it, and each row would then be a finding. A
 * test asks the changelog (testBooksCheck361).
 */
export const LEDGER_NEED = '0.4.67';

/**
 * The release that asks when a provider holds another sale's e-invoice under
 * an invoice's id. An older one would take it as issued on "Try again". A test
 * asks the changelog (testEInvoiceOtherSale).
 */
export const OTHER_EINVOICE_NEED = '0.4.68';

/** Never lowered: what was decided under the newer rules stays. */
export async function needVersion(fyo: Fyo, release: string): Promise<void> {
  const rows = await fyo.db.getSingleValues({
    fieldname: MIN_APP_VERSION,
    parent: ModelNameEnum.SystemSettings,
  });
  const had = rows[0]?.value ? String(rows[0].value) : '0.0.0';
  // Before the release is numbered, this very version has to open it again.
  const needs = Version.gt(release, RUNNING) ? RUNNING : release;
  if (!Version.gt(needs, had)) return;
  await fyo.db.update(ModelNameEnum.SystemSettings, {
    [MIN_APP_VERSION]: needs,
  });
  await fyo.singles.SystemSettings?.set(MIN_APP_VERSION, needs);
}
