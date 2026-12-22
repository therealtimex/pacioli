/**
 * Which side a tax template is for, sales or purchases (issues 256 and 261).
 *
 * - The packs' own templates say it in their name (regional/vn.ts,
 *   regional/sg.ts): `sideInName`.
 * - Any other template in Vietnam or Singapore, by the accounts it posts to:
 *   `taxSideOf`. A rate above zero on the output VAT account is for sales, on
 *   the input VAT account for purchases. VAT held until payment counts where
 *   it is held and where it moves to.
 * - Not known (null), so nothing is chosen or refused for it: a template with
 *   rows on both sides (a reverse charge), on neither, or with only rates of
 *   zero or below there; and every template of another country, where one
 *   account often serves both.
 *
 * Vietnam's 33312, the VAT on imports, is on neither side.
 */
import type { Fyo } from 'fyo';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { ModelNameEnum } from 'models/types';
import {
  isSingaporeCompany,
  SG_GST_INPUT_ACCOUNT,
  SG_GST_OUTPUT_ACCOUNT,
  sgGstCodeSide,
} from 'regional/sg';
import { OUTPUT_VAT_ACCOUNT, parseVatTemplateName } from 'regional/vn';

export type TaxSide = 'sales' | 'purchase';

/** 1331 for goods and services, 1332 for fixed assets. */
const INPUT_VAT_GROUP = '133';

/** The side a template's reserved name says, in this company; else null. */
export function sideInName(fyo: Fyo, tax: unknown): TaxSide | null {
  if (typeof tax !== 'string' || !tax) return null;
  if (isVietnamCompany(fyo)) {
    const parsed = parseVatTemplateName(tax);
    return parsed && (parsed.side === 'OUT' ? 'sales' : 'purchase');
  }
  return isSingaporeCompany(fyo) ? sgGstCodeSide(tax) : null;
}

/** The side a VAT account is on: its own, or that of a group above it. */
export async function accountSideOf(
  fyo: Fyo,
  account: unknown
): Promise<TaxSide | null> {
  const vietnam = isVietnamCompany(fyo);
  if (!vietnam && !isSingaporeCompany(fyo)) return null;
  const seen = new Set<string>();
  let at = typeof account === 'string' ? account : '';
  while (at && !seen.has(at)) {
    seen.add(at);
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: vietnam ? ['parentAccount', 'accountNumber'] : ['parentAccount'],
      filters: { name: at },
    })) as { parentAccount?: string | null; accountNumber?: string | null }[];
    if (!row) return null;
    if (vietnam) {
      const number = String(row.accountNumber ?? '');
      if (number.startsWith(OUTPUT_VAT_ACCOUNT)) return 'sales';
      if (number.startsWith(INPUT_VAT_GROUP)) return 'purchase';
    } else {
      if (at === SG_GST_OUTPUT_ACCOUNT) return 'sales';
      if (at === SG_GST_INPUT_ACCOUNT) return 'purchase';
    }
    at = row.parentAccount ?? '';
  }
  return null;
}

/** The side a template is for: by its name, else by its accounts. */
export async function taxSideOf(
  fyo: Fyo,
  tax: unknown
): Promise<TaxSide | null> {
  const named = sideInName(fyo, tax);
  if (named || typeof tax !== 'string' || !tax) return named;
  if (!isVietnamCompany(fyo) && !isSingaporeCompany(fyo)) return null;
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['account', 'payment_account', 'rate'],
    filters: { parent: tax },
  })) as { account: unknown; payment_account: unknown; rate: unknown }[];
  const above = new Set<TaxSide>();
  const any = new Set<TaxSide>();
  for (const { account, payment_account, rate } of rows) {
    if (!Number(rate)) continue;
    for (const a of [account, payment_account]) {
      const side = await accountSideOf(fyo, a);
      if (!side) continue;
      any.add(side);
      if (Number(rate) > 0) above.add(side);
    }
  }
  return any.size === 1 && above.size === 1 ? [...above][0] : null;
}
