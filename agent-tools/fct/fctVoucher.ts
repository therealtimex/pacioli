/**
 * Pacioli (#111 P4, task p111, a preview): the foreign contractor tax (FCT)
 * drafted with the payment.
 *
 * create_draft_payment, paying a purchase invoice whose party is a foreign
 * contractor (`foreignContractor` on the Vietnamese Party, with its
 * defaults: models/regionalModels/vn/fctParty.ts), drafts ONE journal entry
 * holding the payment and the withholding, so neither can post without the
 * other (team/task/p111/plan.md §2):
 *
 *   price includes the taxes:  Dr 331 B0 / Cr cash B0 − tax / Cr 3331 VAT / Cr 3334 CIT
 *   price excludes the taxes:  Dr 331 B0, Dr borne-tax account tax / Cr cash B0 / Cr 3331 / Cr 3334
 *
 * B0 is the amount settled in đồng: a VND invoice's amount, or a foreign
 * invoice's amount at the payment's rate (round(amount × rate)). The base is
 * B0 (includes) or B0 grossed up once, B0 / (1 − VAT% − CIT%) (excludes);
 * VAT = base × VAT%; CIT = base × CIT% less the treaty relief, each to whole
 * đồng: get_fct_return's own pct/grossUp/rateOn, so a voucher and the
 * month's return give the same đồng.
 *
 * When the tax can't be drafted without guessing (a default missing, books
 * not in VND, a foreign-currency cash account, a date before the rates, no
 * tax account, or no tax at all), the payment is drafted as before and
 * `fct.drafted` is false with the reason in words.
 */
import { Fyo } from 'fyo';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  fctDefaultsFor,
  FctPartyDefaults,
} from 'models/regionalModels/vn/fctParty';
import { formatUnits, Units, ZERO } from '../decimal';
import {
  FCT_CIT_RATES,
  FCT_VAT_RATES,
  grossUp,
  pct,
  Rate,
  rateOn,
} from '../tools/fctReturn';
import { TAX_RETURN_PREVIEW_NOTE } from '../tools/pitReturn';
import type { DraftLine } from '../tools/imports';

export type FctReason =
  | 'FCT_DEFAULTS_MISSING'
  | 'FCT_NOT_VND_BOOKS'
  | 'FCT_FOREIGN_CASH_ACCOUNT'
  | 'FCT_RATE_NOT_IN_FORCE'
  | 'FCT_ACCOUNT_MISSING'
  | 'FCT_NO_TAX';

export interface FctNotDrafted {
  drafted: false;
  party: string;
  reason: FctReason;
  message: string;
  missing?: string[];
  preview: string;
}

export interface FctDrafted {
  drafted: true;
  party: string;
  defaults: FctPartyDefaults;
  vatRate: Rate;
  citRate: Rate;
  base: Units;
  vat: Units;
  citBeforeRelief: Units;
  relief: Units;
  cit: Units;
  tax: Units;
  /** What the contractor receives, in đồng. */
  paid: Units;
  vatAccount: string;
  citAccount: string;
}

export type FctPlan = FctNotDrafted | FctDrafted;

/** Whole đồng with thousands separators: 56444444 → "56,444,444". */
export const dong = (x: Units) =>
  formatUnits(x, 0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

const MISSING_WORDS: Record<string, string> = {
  vatGroup: 'VAT group',
  citLine: 'CIT line',
  priceIncludesTax: 'contract price',
};

const REDO = 'discard this draft, and draft the payment again.';
const HEAD = 'Drafted the payment without foreign contractor tax:';

const notDrafted = (
  party: string,
  reason: FctReason,
  message: string,
  missing?: string[]
): FctNotDrafted => ({
  drafted: false,
  party,
  reason,
  message,
  ...(missing ? { missing } : {}),
  preview: TAX_RETURN_PREVIEW_NOTE,
});

const listed = (xs: string[]) =>
  xs.length <= 1
    ? xs.join('')
    : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`;

/** The leaf (non-group) account with this number, or null. */
async function leafByNumber(fyo: Fyo, numbers: string[]) {
  const rows = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup', 'disabled'],
    filters: { accountNumber: ['in', numbers] } as never,
  })) as Record<string, unknown>[];
  for (const n of numbers) {
    const row = rows.find(
      (r) => r.accountNumber === n && !Number(r.isGroup) && !Number(r.disabled)
    );
    if (row) return row.name as string;
  }
  return null;
}

/**
 * The FCT on a payment to `party`, or null when the party isn't a foreign
 * contractor (or the company isn't Vietnamese): the payment is drafted as
 * before, with no `fct` in the answer.
 */
export async function fctPlanFor(
  fyo: Fyo,
  args: {
    party: string;
    date: string;
    /** The amount settled, in đồng (B0). */
    settled: Units;
    cashAccount: string;
    cashCurrency: string | null;
  }
): Promise<FctPlan | null> {
  const d = await fctDefaultsFor(fyo, args.party);
  if (!d || !d.foreignContractor) return null;
  const { party } = args;
  const company = companyCurrency(fyo);
  if (company !== 'VND')
    return notDrafted(
      party,
      'FCT_NOT_VND_BOOKS',
      `${HEAD} this company keeps its books in ${company}, and the tax is declared in VND. Record the tax with a journal entry the accountant checks.`
    );
  const missing: string[] = [];
  if (!d.vatGroup || !FCT_VAT_RATES[d.vatGroup]) missing.push('vatGroup');
  if (!d.citLine || !FCT_CIT_RATES[d.citLine]) missing.push('citLine');
  if (d.priceIncludesTax === null) missing.push('priceIncludesTax');
  if (missing.length)
    return notDrafted(
      party,
      'FCT_DEFAULTS_MISSING',
      `${HEAD} ${party} has no ${listed(
        missing.map((m) => MISSING_WORDS[m])
      )} set. Set ${
        missing.length === 1 ? 'it' : 'them'
      } on the party (or ask the accountant), ${REDO}`,
      missing
    );
  if (d.priceIncludesTax === false && !d.borneTaxAccount)
    return notDrafted(
      party,
      'FCT_DEFAULTS_MISSING',
      `${HEAD} the price excludes the taxes, and ${party} has no account for the tax this company bears. Set it on the party, ${REDO}`,
      ['borneTaxAccount']
    );
  const vatRate = rateOn(FCT_VAT_RATES[d.vatGroup!], args.date);
  const citRate = rateOn(FCT_CIT_RATES[d.citLine!], args.date);
  if (!vatRate || !citRate) {
    const from = [...FCT_VAT_RATES[d.vatGroup!], ...FCT_CIT_RATES[d.citLine!]]
      .map((r) => r.from)
      .sort()
      .reverse()[0];
    return notDrafted(
      party,
      'FCT_RATE_NOT_IN_FORCE',
      `${HEAD} it is dated ${args.date}, before the rates Pacioli knows apply (${from}).`
    );
  }
  if (args.cashCurrency && args.cashCurrency !== company)
    return notDrafted(
      party,
      'FCT_FOREIGN_CASH_ACCOUNT',
      `${HEAD} it is paid from ${args.cashAccount}, a ${args.cashCurrency} account, and Pacioli doesn't yet split the tax out of a foreign-currency payment. Pay it from a VND account, or record the tax with a journal entry the accountant checks.`
    );

  const base = d.priceIncludesTax
    ? args.settled
    : grossUp(args.settled, vatRate.percent + citRate.percent);
  const vat = pct(base, vatRate.percent);
  const citBeforeRelief = pct(base, citRate.percent);
  const relief = pct(citBeforeRelief, d.treatyCitReliefPercent);
  const cit = citBeforeRelief - relief;
  const tax = vat + cit;
  if (tax === ZERO)
    return notDrafted(
      party,
      'FCT_NO_TAX',
      `No foreign contractor tax on this payment: ${party}'s VAT group and CIT line give no tax (not subject, or fully relieved). Drafted the payment alone.`
    );

  const vatAccount =
    vat > ZERO ? await leafByNumber(fyo, ['3331', '33311']) : '';
  const citAccount = cit > ZERO ? await leafByNumber(fyo, ['3334']) : '';
  if (vatAccount === null || citAccount === null)
    return notDrafted(
      party,
      'FCT_ACCOUNT_MISSING',
      `${HEAD} this company's chart has no ${
        vatAccount === null ? '3331 (or 33311)' : '3334'
      } account. Add it, ${REDO}`
    );

  return {
    drafted: true,
    party,
    defaults: d,
    vatRate,
    citRate,
    base,
    vat,
    citBeforeRelief,
    relief,
    cit,
    tax,
    paid: d.priceIncludesTax ? args.settled - tax : args.settled,
    vatAccount,
    citAccount,
  };
}

/**
 * The voucher's lines after the payable line (which the caller builds: it
 * is foreign for a foreign invoice): the cash line, the borne tax, the two
 * taxes. Amounts in đồng; credits negative.
 */
export function fctLines(plan: FctDrafted, cashAccount: string): DraftLine[] {
  const lines: DraftLine[] = [];
  if (plan.defaults.priceIncludesTax === false)
    lines.push({ account: plan.defaults.borneTaxAccount!, amount: plan.tax });
  lines.push({ account: cashAccount, amount: -plan.paid });
  if (plan.vat > ZERO)
    lines.push({ account: plan.vatAccount, amount: -plan.vat });
  if (plan.cit > ZERO)
    lines.push({ account: plan.citAccount, amount: -plan.cit });
  return lines;
}

/** The voucher's remark (Product/UX W2). */
export function fctRemark(
  plan: FctDrafted,
  invoice: string,
  settledWords: string
): string {
  return `Payment of ${invoice} to ${
    plan.party
  }: ${settledWords}, with foreign contractor tax withheld: VAT ${dong(
    plan.vat
  )}, CIT ${dong(plan.cit)} (a preview).`;
}

const label = (key: string) =>
  key
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
    .trim();

/** The answer's `fct` block (Product/UX W2's summary lines). */
export function fctAnswer(plan: FctDrafted, exchangeRate?: string | null) {
  const v = plan.vatRate.percent;
  const c = plan.citRate.percent;
  const includes = plan.defaults.priceIncludesTax === true;
  const relief = plan.defaults.treatyCitReliefPercent;
  const settled = includes ? plan.base : plan.paid;
  const summary = [
    'Drafted one voucher for the payment and the foreign contractor tax: it posts both together after approval.',
    includes
      ? `Contract price includes the taxes, so the base is the amount settled: ${dong(
          plan.base
        )}.`
      : `Contract price excludes the taxes, so the base is grossed up: ${dong(
          settled
        )} / (1 − ${v}% − ${c}%) = ${dong(plan.base)}.`,
    `VAT ${v}% (${label(plan.defaults.vatGroup!)}): ${dong(
      plan.vat
    )}. CIT ${c}% (${label(plan.defaults.citLine!)}): ${dong(
      plan.citBeforeRelief
    )}${relief ? `, less ${relief}% treaty relief: ${dong(plan.cit)}` : ''}.`,
    includes
      ? `Paid to the contractor: ${dong(plan.paid)} (${dong(
          plan.base
        )} less the tax withheld, ${dong(plan.tax)}).`
      : `Paid to the contractor: ${dong(
          plan.paid
        )}. Tax this company bears, on ${String(
          plan.defaults.borneTaxAccount
        )}: ${dong(plan.tax)}.`,
    'A preview: a Vietnamese accountant should check the rates and accounts.',
  ];
  const m = (x: Units) => formatUnits(x, 2);
  return {
    drafted: true as const,
    party: plan.party,
    vatGroup: plan.defaults.vatGroup,
    citLine: plan.defaults.citLine,
    priceIncludesTax: includes,
    treatyCitReliefPercent: relief,
    ...(exchangeRate ? { exchangeRate } : {}),
    base: m(plan.base),
    grossUp: includes ? null : `net / (1 − ${v}% − ${c}%)`,
    vat: m(plan.vat),
    vatRate: plan.vatRate,
    citBeforeRelief: m(plan.citBeforeRelief),
    relief: m(plan.relief),
    cit: m(plan.cit),
    citRate: plan.citRate,
    totalTax: m(plan.tax),
    paid: m(plan.paid),
    borneTaxAccount: includes ? null : plan.defaults.borneTaxAccount,
    vatAccount: plan.vat > ZERO ? plan.vatAccount : null,
    citAccount: plan.cit > ZERO ? plan.citAccount : null,
    summary,
    preview: TAX_RETURN_PREVIEW_NOTE,
  };
}
