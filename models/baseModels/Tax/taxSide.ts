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
 *   account often serves both. In Vietnam the account's number is the only
 *   sign: a company's own VAT account with no number, or one outside 33311
 *   and 133, isn't known either, so its templates are never checked.
 *
 * Vietnam's 33312, the VAT on imports, is on neither side.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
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

/** VAT on imports, paid at customs: owed, and not to the supplier. */
export const IMPORT_VAT_ACCOUNT = '33312';

/** Whether an account's number, or a group's above it, starts with `code`. */
export async function isUnderCode(
  fyo: Fyo,
  account: string,
  code: string
): Promise<boolean> {
  const seen = new Set<string>();
  let at = account;
  while (at && !seen.has(at)) {
    seen.add(at);
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['parentAccount', 'accountNumber'],
      filters: { name: at },
    })) as { parentAccount?: string | null; accountNumber?: string | null }[];
    if (String(row?.accountNumber ?? '').startsWith(code)) return true;
    at = row?.parentAccount ?? '';
  }
  return false;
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

/**
 * Whether an account is for VAT, by its number: its own, or that of the group
 * above it. null: that doesn't say, as for one in 333 without a number.
 */
export async function isVatByNumber(
  fyo: Fyo,
  account: string
): Promise<boolean | null> {
  const seen = new Set<string>();
  for (let at = account; at && !seen.has(at); ) {
    seen.add(at);
    const [row] = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['parentAccount', 'accountNumber'],
      filters: { name: at },
    })) as { parentAccount?: string | null; accountNumber?: string | null }[];
    const number = String(row?.accountNumber ?? '');
    if (/^(133|3331)/.test(number)) return true;
    if (number)
      return at === account || (number.length > 2 && number !== '333')
        ? false
        : null;
    at = row?.parentAccount ?? '';
  }
  return null;
}
/** Known not to be for VAT. */
export const isNotVat = async (fyo: Fyo, account: string): Promise<boolean> =>
  (await isVatByNumber(fyo, account)) === false;

/** A tax on this account can be VAT, and its number doesn't say which side's. */
export const mayBeVat = async (fyo: Fyo, account: string): Promise<boolean> =>
  (await accountSideOf(fyo, account)) === null &&
  !(await isNotVat(fyo, account));

/**
 * A sale's tax on this account is VAT on sales by its number or its group's,
 * such as 01 below 33311, or can be. The lists and the return read only their own accounts,
 * so on another one it has to be named.
 */
export const mayBeSalesVat = async (
  fyo: Fyo,
  account: string
): Promise<boolean> =>
  (await accountSideOf(fyo, account)) === 'sales' ||
  (await mayBeVat(fyo, account));

interface Posts {
  account: string;
  side: TaxSide;
  above: boolean;
}

/** The VAT accounts a template's rows with a rate post to, or move to. */
async function vatAccountsOf(fyo: Fyo, tax: string): Promise<Posts[]> {
  const rows = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['account', 'payment_account', 'rate'],
    filters: { parent: tax },
  })) as { account: unknown; payment_account: unknown; rate: unknown }[];
  const posts: Posts[] = [];
  for (const { account, payment_account, rate } of rows) {
    if (!Number(rate)) continue;
    for (const a of [account, payment_account]) {
      const side = await accountSideOf(fyo, a);
      if (side)
        posts.push({ account: String(a), side, above: Number(rate) > 0 });
    }
  }
  return posts;
}

/** The side a template is for: by its name, else by its accounts. */
export async function taxSideOf(
  fyo: Fyo,
  tax: unknown
): Promise<TaxSide | null> {
  const named = sideInName(fyo, tax);
  if (named || typeof tax !== 'string' || !tax) return named;
  if (!isVietnamCompany(fyo) && !isSingaporeCompany(fyo)) return null;
  const posts = await vatAccountsOf(fyo, tax);
  const [first] = posts;
  return first &&
    posts.every((p) => p.side === first.side) &&
    posts.some((p) => p.above)
    ? first.side
    : null;
}

/** The first account of the other side than `side` a template posts to. */
export async function wrongAccountOf(
  fyo: Fyo,
  tax: string,
  side: TaxSide
): Promise<string | null> {
  const posts = await vatAccountsOf(fyo, tax);
  return posts.find((p) => p.side !== side && p.above)?.account ?? null;
}

/**
 * Whether a credit or debit note's line has a tax its item has on the invoice
 * returned: a note mirrors its invoice, whatever side that tax is for.
 */
export async function returnedTaxes(
  doc: Doc
): Promise<(row: object) => boolean> {
  const invoice = doc.returnAgainst;
  if (typeof invoice !== 'string' || !invoice) return () => false;
  const rows = (await doc.fyo.db.getAllRaw(`${doc.schemaName}Item`, {
    fields: ['item', 'tax'],
    filters: { parent: invoice },
  })) as { item?: string; tax?: string }[];
  const had = new Set(rows.map((r) => JSON.stringify([r.item, r.tax])));
  return (row) => {
    const { item, tax } = row as { item?: string; tax?: string };
    return had.has(JSON.stringify([item, tax]));
  };
}
