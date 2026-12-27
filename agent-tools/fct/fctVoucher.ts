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
import { DateTime } from 'luxon';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  fctDefaultsFor,
  FctPartyDefaults,
} from 'models/regionalModels/vn/fctParty';
import { formatUnits, Units, ZERO } from '../decimal';
import {
  LocalRemarkLanguage,
  remarkAmount,
  RemarkLanguage,
  remarkNumber,
} from 'utils/remarks';
import { REMARK_WORDS } from 'utils/remarkWords';
import {
  FCT_CIT_RATES,
  FCT_VAT_RATES,
  wholeDown,
  Rate,
  rateOn,
  UNSPLIT_LINE,
} from '../tools/fctReturn';
import { GOODS_APART_RATES, PartTax, partTax } from './goodsApart';
import { goodsOfDraft } from './goodsPaid';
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
  /**
   * Issue 382: the figures above are the sum of these two, when the owner
   * said that goods and services have prices of their own.
   */
  parts?: { services: PartTax; goods: PartTax; settledGoods: Units };
  /** What the owner's answer, not given yet, could change. */
  goodsNote?: string;
  /**
   * Issue 382: the bill has goods, or the owner answered for it. `answer` null:
   * not yet; `less`: how much less the tax is with a yes;
   * `unticked`: a yes, and no line of the bill is marked as imported goods.
   */
  goods?: { answer: boolean | null; less?: Units; unticked?: boolean };
  vatAccount: string;
  citAccount: string;
}

export type FctPlan = FctNotDrafted | FctDrafted;

/** Whole đồng with thousands separators: 56444444 → "56,444,444". */
export const dong = (x: Units) =>
  formatUnits(x, 0).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

/** The fields' labels (Product/UX R1). */
export const FCT_FIELD_WORDS: Record<string, string> = {
  vatGroup: 'VAT rate',
  citLine: 'CIT rate',
  priceIncludesTax: 'contract price',
  treatyCitReliefPercent: 'treaty relief',
};

const REDO = 'then discard this draft and draft the payment again.';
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

/** A date in the app's format (SystemSettings.dateFormat). */
function appDate(fyo: Fyo, iso: string) {
  const format =
    (fyo.singles.SystemSettings?.dateFormat as string) || 'yyyy-MM-dd';
  const d = DateTime.fromISO(iso);
  return d.isValid ? d.toFormat(format) : iso;
}

/** "2000.00" → "2,000.00"; "25400" → "25,400". */
export const grouped = (x: string) => {
  const [i, f] = x.split('.');
  const g = i.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return f === undefined ? g : `${g}.${f}`;
};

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
    /** The bill it pays, and how much of it, in the bill's currency. */
    pays: { bill: string; amount: Units; voucher?: string };
    cashAccount: string;
    cashCurrency: string | null;
    /**
     * #111 piece D (task vn11): books kept in another currency, an invoice
     * in VND paid from a VND account: `settled` is the đồng paid, and the
     * voucher's lines are at the payment's rate (fctLinesAtRate).
     */
    inVnd?: boolean;
  }
): Promise<FctPlan | null> {
  const d = await fctDefaultsFor(fyo, args.party);
  if (!d || !d.foreignContractor) return null;
  const { party } = args;
  const company = companyCurrency(fyo);
  if (company !== 'VND' && !args.inVnd)
    return notDrafted(
      party,
      'FCT_NOT_VND_BOOKS',
      `${HEAD} this company keeps its books in ${company}, and the tax is declared in VND. Pacioli drafts it with the payment when it's paid from a VND account, at vndRate (the đồng per ${company} on the bank advice); otherwise ask your accountant how to record the tax with a journal entry.`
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
        missing.map((m) => FCT_FIELD_WORDS[m])
      )} set. Ask your accountant for ${
        missing.length === 1 ? 'it' : 'them'
      } and set ${missing.length === 1 ? 'it' : 'them'} on the party, ${REDO}`,
      missing
    );
  if (d.priceIncludesTax === false && !d.borneTaxAccount)
    return notDrafted(
      party,
      'FCT_DEFAULTS_MISSING',
      `${HEAD} the price excludes the taxes, and ${party} has no account for the tax this company bears. Ask your accountant which account, set it on the party, ${REDO}`,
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
      `${HEAD} it's dated ${appDate(
        fyo,
        args.date
      )}, and Pacioli has the rates from ${appDate(
        fyo,
        from
      )} only. Ask your accountant for the tax under the rules on that date before this is approved.`
    );
  }
  if (
    args.cashCurrency &&
    args.cashCurrency !== company &&
    !(args.inVnd && args.cashCurrency === 'VND')
  )
    return notDrafted(
      party,
      'FCT_FOREIGN_CASH_ACCOUNT',
      `${HEAD} it's paid from ${args.cashAccount}, a foreign-currency account (${args.cashCurrency}), and Pacioli can't yet take the tax out of a payment in a foreign currency. To withhold it, discard this draft and pay from a VND account, or ask your accountant how to record the tax on this payment.`
    );

  const terms = {
    priceIncludesTax: d.priceIncludesTax === true,
    treatyCitReliefPercent: d.treatyCitReliefPercent,
  };
  const rates = { vat: vatRate.percent, cit: citRate.percent };
  const inOne = partTax(args.settled, rates, terms);
  const its = await goodsOfDraft(fyo, {
    party,
    date: args.date,
    ...args.pays,
  });
  // Rounded down to whole đồng, as the return does.
  const dongOf = (goods: Units) =>
    args.pays.amount > ZERO
      ? wholeDown((args.settled * goods) / args.pays.amount)
      : ZERO;
  const split = (goods: Units) => {
    const services = partTax(args.settled - goods, rates, terms);
    const ofGoods = partTax(goods, GOODS_APART_RATES, terms);
    return { services, goods: ofGoods, settledGoods: goods };
  };
  const unsplit = d.citLine === UNSPLIT_LINE;
  const parts =
    its.answer === true && !unsplit && its.goods > ZERO
      ? split(dongOf(its.goods))
      : undefined;
  const all = parts ? [parts.services, parts.goods] : [inOne];
  const total = (k: keyof PartTax) => all.reduce((n, x) => n + x[k], ZERO);
  const base = total('base');
  const vat = total('vat');
  const citBeforeRelief = total('citBeforeRelief');
  const relief = total('relief');
  const cit = total('cit');
  let goodsNote: string | undefined;
  let goodsLess: Units | undefined;
  const unticked = its.answer === true && !unsplit && its.goods <= ZERO;
  if (its.answer === true && unsplit)
    goodsNote = `The owner said that ${party}'s goods and services have prices of their own, but the CIT rate chosen is for values that aren't split. The tax is on the whole at that rate, until the owner changes one of the two.`;
  else if (unticked)
    // Issue 403: import VAT is never on a bill, so only the owner can say.
    goodsNote = `The answer is yes, but no line of this bill is marked as imported goods, so all of it is taxed as services. If it has imported goods, ask the owner to tick them on the Foreign contractors page before this is approved, ${REDO}`;
  else if (its.answer === null && !unsplit && its.goods > ZERO) {
    const would = split(dongOf(its.goods));
    const less =
      inOne.vat +
      inOne.cit -
      (would.services.vat +
        would.services.cit +
        would.goods.vat +
        would.goods.cit);
    if (less > ZERO) {
      goodsLess = less;
      goodsNote = `The bill has VAT on imported goods, and the tax is on the whole payment. If the contract gives goods and services prices of their own, the tax is ${dong(
        less
      )} less: ask the owner to say so on the Foreign contractors page before this is approved, ${REDO}`;
    }
  }
  const tax = vat + cit;
  if (tax === ZERO)
    return notDrafted(
      party,
      'FCT_NO_TAX',
      `Drafted the payment without foreign contractor tax: ${party}'s VAT rate and CIT rate give no tax (not subject, or fully relieved by the treaty).`
    );

  const vatAccount =
    vat > ZERO ? await leafByNumber(fyo, ['3331', '33311']) : '';
  const citAccount = cit > ZERO ? await leafByNumber(fyo, ['3334']) : '';
  if (vatAccount === null || citAccount === null)
    return notDrafted(
      party,
      'FCT_ACCOUNT_MISSING',
      `${HEAD} this company's chart has no ${
        vatAccount === null
          ? 'account for the VAT withheld (3331 VAT payable, or its 33311 output VAT)'
          : 'account for the CIT withheld (3334 Corporate income tax)'
      }. Add it, ${REDO}`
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
    ...(parts ? { parts } : {}),
    ...(goodsNote ? { goodsNote } : {}),
    ...(its.answer !== null || its.goods > ZERO
      ? {
          goods: {
            answer: its.answer,
            ...(goodsLess ? { less: goodsLess } : {}),
            ...(unticked ? { unticked } : {}),
          },
        }
      : {}),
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

/**
 * #111 piece D: the same lines on books kept in another currency, for an
 * invoice in VND paid from a VND account. The cash line is in VND at the
 * payment's `rate` (books currency per đồng); the tax lines are in the
 * books' currency at that rate, the last one taking the rounding, so the
 * entry balances at the rate (the core checks it) and the đồng stay exact
 * on the payable and cash lines, which get_fct_return reads.
 */
export function fctLinesAtRate(
  plan: FctDrafted,
  cashAccount: string,
  /** The VND lines' rate (books currency per đồng), as the line keeps it. */
  rate: string,
  /** Đồng in the books' currency at the payment's rate. */
  at: (vnd: Units) => Units,
  /** The payable line's amount in the books' currency. */
  partyBooks: Units
): DraftLine[] {
  const borne = plan.defaults.priceIncludesTax === false ? at(plan.tax) : ZERO;
  const cash = at(plan.paid);
  const vat = plan.vat > ZERO ? at(plan.vat) : ZERO;
  // What's left of the debits: the last tax line's, so the entry balances.
  const rest = partyBooks + borne - cash - vat;
  const lines: DraftLine[] = [];
  if (borne > ZERO)
    lines.push({ account: plan.defaults.borneTaxAccount!, amount: borne });
  lines.push({
    account: cashAccount,
    amount: -cash,
    foreign: plan.paid,
    foreignSide: 'credit',
    exchangeRate: rate,
  });
  if (plan.cit > ZERO) {
    if (plan.vat > ZERO) lines.push({ account: plan.vatAccount, amount: -vat });
    lines.push({ account: plan.citAccount, amount: -rest });
  } else lines.push({ account: plan.vatAccount, amount: -(vat + rest) });
  return lines;
}

/**
 * The entry's remark (Product/UX R2): the approver reads it beside the
 * lines, so it carries the sum. `foreign` is the invoice's currency, amount
 * and the payment's rate, for a foreign invoice.
 */
export function fctRemark(
  plan: FctDrafted,
  invoice: string,
  foreign?: { currency: string; amount: string; rate: string } | null,
  exchange?: FctExchange | null,
  language: RemarkLanguage = 'en'
): string {
  if (language !== 'en')
    return fctRemarkIn(language, plan, invoice, foreign, exchange);
  const head = `Payment of ${invoice} to ${plan.party}:`;
  const fx = foreign
    ? `${foreign.currency} ${grouped(foreign.amount)} at ${grouped(
        foreign.rate
      )}, `
    : '';
  const sentences: string[] = [];
  if (plan.defaults.priceIncludesTax)
    sentences.push(
      `${head} ${fx}${dong(
        plan.base
      )} less foreign contractor tax withheld (VAT ${dong(
        plan.vat
      )}, CIT ${dong(plan.cit)}), so ${dong(plan.paid)} paid`
    );
  else sentences.push(`${head} ${fx}${dong(plan.paid)} paid in full`);
  if (plan.parts)
    sentences.push(
      `Of it, ${dong(
        plan.parts.settledGoods
      )} is for goods with a price of their own: no VAT, CIT ${
        GOODS_APART_RATES.cit
      }%`
    );
  // Product/UX PRODUCTUX-2 S3-1: the exchange line, explained.
  if (exchange)
    sentences.push(
      `At the invoice's rate of ${grouped(exchange.from)} that's ${dong(
        exchange.book
      )}, so the ${dong(exchange.amount)} difference is an exchange ${
        exchange.gain ? 'gain' : 'loss'
      } on ${exchange.account}`
    );
  if (!plan.defaults.priceIncludesTax) {
    // S4-1: the borne tax's total; only a tax above 0 is named.
    const parts = [
      ...(plan.vat > ZERO ? [`VAT ${dong(plan.vat)}`] : []),
      ...(plan.cit > ZERO ? [`CIT ${dong(plan.cit)}`] : []),
    ];
    sentences.push(
      `Foreign contractor tax this company bears, on ${String(
        plan.defaults.borneTaxAccount
      )}: ${parts.join(' and ')}${
        parts.length > 1 ? `, ${dong(plan.tax)} in all` : ''
      }`
    );
  }
  return `${sentences.join('. ')} (a preview).`;
}

/**
 * Task lr1: the same remark in vi or pl (Product/UX p111 R2 vi, S3-1, S4-1),
 * amounts in the language's format: vi "2.000,00 USD theo tỷ giá 25.400".
 */
function fctRemarkIn(
  language: LocalRemarkLanguage,
  plan: FctDrafted,
  invoice: string,
  foreign?: { currency: string; amount: string; rate: string } | null,
  exchange?: FctExchange | null
): string {
  const w = REMARK_WORDS.fct[language];
  const vnd = (x: Units) => remarkAmount(language, formatUnits(x, 0), 'VND');
  const head = w.head(invoice, plan.party);
  const fx = foreign
    ? w.fx(
        remarkAmount(language, foreign.amount, foreign.currency, true),
        remarkNumber(language, foreign.rate)
      )
    : '';
  const sentences: string[] = [];
  if (plan.defaults.priceIncludesTax)
    sentences.push(
      `${head} ${fx}${w.withheld(
        vnd(plan.base),
        vnd(plan.vat),
        vnd(plan.cit),
        vnd(plan.paid)
      )}`
    );
  else sentences.push(`${head} ${fx}${w.inFull(vnd(plan.paid))}`);
  if (plan.parts)
    sentences.push(
      w.goods(vnd(plan.parts.settledGoods), GOODS_APART_RATES.cit)
    );
  if (exchange)
    sentences.push(
      w.exchange(
        remarkNumber(language, exchange.from),
        vnd(exchange.book),
        vnd(exchange.amount),
        exchange.gain,
        exchange.account
      )
    );
  if (!plan.defaults.priceIncludesTax) {
    const parts = [
      ...(plan.vat > ZERO ? [w.vat(vnd(plan.vat))] : []),
      ...(plan.cit > ZERO ? [w.cit(vnd(plan.cit))] : []),
    ];
    sentences.push(
      w.borne(
        String(plan.defaults.borneTaxAccount),
        parts,
        parts.length > 1 ? vnd(plan.tax) : null
      )
    );
  }
  return `${sentences.join('. ')}${w.preview}`;
}

/** The exchange difference the core put on a foreign voucher. */
export interface FctExchange {
  from: string;
  to: string;
  amount: Units;
  account: string;
  gain: boolean;
  /** The payable line as posted, at the invoice's book value. */
  book: Units;
}

/** Product/UX PRODUCTUX-2 S4-2: the accounts the entry credits with tax. */
const owed = (plan: FctDrafted) => {
  const n = (a: string) => a.split(' ')[0];
  const accounts = [
    ...(plan.vat > ZERO ? [n(plan.vatAccount)] : []),
    ...(plan.cit > ZERO ? [n(plan.citAccount)] : []),
  ];
  return `The tax stays owed on ${accounts.join(
    ' and '
  )} until it's paid to the State.`;
};

const label = (key: string) =>
  key
    .replace(/([A-Z])/g, ' $1')
    .toLowerCase()
    .trim();

/** The base and the taxes in words, with goods and services each for itself. */
function splitSummary(
  plan: FctDrafted,
  { services, goods, settledGoods }: NonNullable<FctDrafted['parts']>
): string[] {
  const v = plan.vatRate.percent;
  const c = plan.citRate.percent;
  const g = GOODS_APART_RATES.cit;
  const includes = plan.defaults.priceIncludesTax === true;
  const settled = includes ? plan.base : plan.paid;
  const less = (x: PartTax) =>
    x.relief > ZERO
      ? `${dong(x.citBeforeRelief)}, less ${
          plan.defaults.treatyCitReliefPercent
        }% treaty relief (${dong(x.relief)}), so ${dong(x.cit)}`
      : dong(x.cit);
  const up = (x: PartTax, rate: string) =>
    includes ? '' : `, grossed up by ${rate} to ${dong(x.base)}`;
  return [
    `Goods and services have prices of their own (the owner's answer), so each has its own taxes. The payment has the bill's proportion; if it's for the goods or the services only, ask your accountant, or enter the goods and the services as two bills.`,
    `Goods: ${dong(settledGoods)}${up(
      goods,
      `1 − ${g}%`
    )}. No VAT. CIT ${g}%: ${less(goods)}.`,
    `Services: ${dong(settled - settledGoods)}${up(
      services,
      `1 − ${v}% − ${c}%`
    )}. VAT ${v}% (${label(plan.defaults.vatGroup!)}): ${dong(
      services.vat
    )}. CIT ${c}% (${label(plan.defaults.citLine!)}): ${less(services)}.`,
  ];
}

/** The answer's `fct` block (Product/UX W2's summary lines). */
export function fctAnswer(
  plan: FctDrafted,
  exchangeRate?: string | null,
  exchange?: FctExchange | null
) {
  const v = plan.vatRate.percent;
  const c = plan.citRate.percent;
  const includes = plan.defaults.priceIncludesTax === true;
  const relief = plan.defaults.treatyCitReliefPercent;
  const settled = includes ? plan.base : plan.paid;
  const summary = [
    'Drafted one entry holding the payment and the foreign contractor tax: once approved, both are recorded together.',
    ...(plan.parts
      ? splitSummary(plan, plan.parts)
      : [
          includes
            ? `Contract price includes the taxes, so the base is the amount settled: ${dong(
                plan.base
              )}.`
            : `The price excludes the taxes, so they're worked out on the price grossed up to include them: ${dong(
                settled
              )} / (1 − ${v}% − ${c}%) = ${dong(plan.base)}.`,
          `VAT ${v}% (${label(plan.defaults.vatGroup!)}): ${dong(
            plan.vat
          )}. CIT ${c}% (${label(plan.defaults.citLine!)}): ${dong(
            plan.citBeforeRelief
          )}${
            relief
              ? `, less ${relief}% treaty relief (${dong(
                  plan.relief
                )}), so ${dong(plan.cit)}`
              : ''
          }.`,
        ]),
    ...(plan.goodsNote ? [plan.goodsNote] : []),
    includes
      ? `Paid to the contractor: ${dong(plan.paid)} (${dong(
          plan.base
        )} less the tax withheld, ${dong(plan.tax)}). ${owed(plan)}`
      : `Paid to the contractor: ${dong(
          plan.paid
        )}. Tax this company bears, on ${String(
          plan.defaults.borneTaxAccount
        )}: ${dong(plan.tax)}. ${owed(plan)}`,
    ...(exchange
      ? [
          `The rate moved since the invoice, from ${grouped(
            exchange.from
          )} to ${grouped(exchange.to)}: an exchange ${
            exchange.gain ? 'gain' : 'loss'
          } of ${dong(exchange.amount)} on ${exchange.account}.`,
        ]
      : []),
    'A preview: ask your accountant to check the rates and accounts.',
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
    // Issue 382: what of the figures here is for the goods, at rates of their
    // own; the rates above are then for the services only.
    ...(plan.parts
      ? {
          goods: {
            settled: m(plan.parts.settledGoods),
            base: m(plan.parts.goods.base),
            vat: m(plan.parts.goods.vat),
            cit: m(plan.parts.goods.cit),
            relief: m(plan.parts.goods.relief),
            vatPercent: GOODS_APART_RATES.vat,
            citPercent: GOODS_APART_RATES.cit,
            grossUp: includes ? null : `net / (1 − ${GOODS_APART_RATES.cit}%)`,
          },
        }
      : {}),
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
