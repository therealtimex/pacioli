/**
 * Issue 403: a tax template that puts the VAT on imports (33312) on what the
 * company owes a supplier. That VAT is paid to customs, so the supplier would
 * be paid too much, and the VAT return would say nothing.
 *
 * Refused where the template is made or its rows change (Tax.ts), and on a
 * line of a bill or a purchase order that names one made before (wrongSide.ts).
 * A template on 1331 or a cost with 33312 below zero stays: its rows cancel
 * out, and the supplier is owed the price alone. A posted bill, and a debit
 * note on its bill's own tax, are left as they are. Vietnam only.
 */
import type { Fyo } from 'fyo';
import { ValidationError } from 'fyo/utils/errors';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { whoCannotDeductOn } from 'models/vatMethod';
import { IMPORT_VAT_ACCOUNT, isUnderCode } from './taxSide';

export const IMPORT_VAT_ON_SUPPLIER = 'IMPORT_VAT_ON_SUPPLIER';

export interface TaxRow {
  account?: unknown;
  payment_account?: unknown;
  rate?: unknown;
}

/** 'adds' to what is owed to the supplier, or takes it 'off'. */
export type ImportVatEffect = 'adds' | 'off';

/** A rate in millionths, so that 8.5 less 8.5 is nothing. */
const exact = (rate: unknown) => Math.round((Number(rate) || 0) * 1e6);

/** What these rows do with the VAT on imports; null when nothing is wrong. */
export async function importVatEffect(
  fyo: Fyo,
  rows: TaxRow[]
): Promise<ImportVatEffect | null> {
  if (!isVietnamCompany(fyo)) return null;
  let taken = 0;
  let others = 0;
  for (const { account, payment_account, rate } of rows) {
    const n = exact(rate);
    if (!n) continue;
    let imports = false;
    for (const a of [account, payment_account])
      imports ||=
        typeof a === 'string' &&
        (await isUnderCode(fyo, a, IMPORT_VAT_ACCOUNT));
    if (imports && n > 0) return 'adds';
    if (imports) taken -= n;
    else if (n > 0) others += n;
  }
  return taken > others ? 'off' : null;
}

export async function importVatEffectOf(
  fyo: Fyo,
  tax: string
): Promise<ImportVatEffect | null> {
  if (!isVietnamCompany(fyo)) return null;
  return importVatEffect(
    fyo,
    (await fyo.db.getAllRaw('TaxDetail', {
      fields: ['account', 'payment_account', 'rate'],
      filters: { parent: tax },
    })) as TaxRow[]
  );
}

export const onSupplierWords = (effect: ImportVatEffect): string =>
  `${
    effect === 'adds'
      ? 'puts the VAT on imports (33312) on'
      : 'takes the VAT on imports (33312) off'
  } what you owe the supplier, but that VAT is paid to customs.`;

/** How that VAT is booked, by whether the company deducts VAT on the day. */
export async function importVatEntryWords(
  fyo: Fyo,
  day: string
): Promise<string> {
  return (await whoCannotDeductOn(fyo, day))
    ? 'book the VAT with an entry: debit what the goods or the cost are booked on, credit 33312. For goods in stock, ask your accountant first.'
    : 'book the VAT with an entry: debit 1331 (1332 for a fixed asset), credit 33312.';
}

/** The way without the tax: the entry, then customs or a forwarder. */
export const importVatWay = async (fyo: Fyo, day: string): Promise<string> =>
  `Then ${await importVatEntryWords(
    fyo,
    day
  )} When customs is paid: debit 33312, credit the bank. If a forwarder paid customs for you: debit 33312, credit what you owe the forwarder.`;

export class ImportVatTemplateError extends ValidationError {
  code = IMPORT_VAT_ON_SUPPLIER;
  constructor(message: string) {
    super(message);
    this.name = 'ImportVatTemplateError';
  }
}

/** A template made, or its rows changed. */
export async function assertNoImportVatOnSupplier(
  fyo: Fyo,
  rows: TaxRow[],
  day: string
): Promise<void> {
  const effect = await importVatEffect(fyo, rows);
  if (!effect) return;
  throw new ImportVatTemplateError(
    `This template ${onSupplierWords(
      effect
    )} Nothing was saved. Enter the supplier's bill without it. ${await importVatWay(
      fyo,
      day
    )}`
  );
}
