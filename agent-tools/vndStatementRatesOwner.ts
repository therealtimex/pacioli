/**
 * Pacioli (#111 C, task vn11): the owner saves a fiscal year's rates for its
 * statements in VND (lead LEAD-OK-C-D; C1: the agent reads them, never
 * saves them). `POST /api/approvals/settings` with `vndStatementRates`, the
 * settings' owner gate.
 *
 * - Only the rates given change; null clears one. Part of the year's rates
 *   may be saved (Product/UX PRODUCTUX-18 Q4): the forms say what's left.
 * - One approver action per save, its rows carrying its id, in one
 *   transaction. A change is a new row; the old one stays (the history the
 *   forms' rates line names). Nothing changed records nothing.
 * - Equity at the year's start keeps the books' amount at that day it was
 *   saved against (S3-5). Saving rates posts nothing.
 */
import type { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { booksInVnd } from 'models/regionalModels/vn/vndFigures';
import {
  savedStatementRates,
  statementRateKey,
  StatementRateInput,
  STATEMENT_YEAR_RATES,
  VND_STATEMENT_RATE,
} from 'models/regionalModels/vn/vndStatementRates';
import { ModelNameEnum } from 'models/types';
import { fieldError } from './errors';
import { fiscalYearOf } from './forms/fiscalYear';
import { formatRate } from './forms/translate';
import { recordApproverAction } from './selfApproval';
import { InferShape, s } from './spec';

export const SET_VND_STATEMENT_RATES_ACTION = 'set_vnd_statement_rates';
const NOTHING = 'Nothing was saved.';
const RATE = /^\d{1,9}(\.\d{1,9})?$/;
const DONG = /^-?\d{1,15}$/;
const prefix = 'vndStatementRates';

const rate = (description: string) =>
  s.optional(s.nullable(s.string({ max: 19, description })));

export const vndStatementRatesSpec = s.object({
  fiscalYear: s.date(
    'A day of the fiscal year the rates are for (its first day, say).'
  ),
  closingRate: rate("VND per unit of the books' currency at the year's end."),
  openingRate: rate(
    "At the end of the year before (left out: that year's saved closing rate)."
  ),
  averageRate: rate("The year's average."),
  comparativeAverageRate: rate(
    "The year before's average (left out: that year's saved average)."
  ),
  comparativeOpeningRate: rate(
    "At the year before's start (left out: that year's saved opening rate)."
  ),
  spotRates: s.optional(
    s.array(
      s.object({
        date: s.date('The day equity moved.'),
        rate: s.nullable(s.string({ max: 19 })),
      }),
      { max: 400 }
    )
  ),
  equityAtStart: s.optional(
    s.array(
      s.object({
        account: s.string({
          max: 40,
          description: 'The equity account, by number (e.g. "4111").',
        }),
        amount: s.nullable(
          s.string({
            max: 20,
            description:
              "Its VND at the year's start, whole đồng, a credit balance as positive.",
          })
        ),
      }),
      { max: 200 }
    )
  ),
});
export type VndStatementRatesInput = InferShape<
  typeof vndStatementRatesSpec.shape
>;

interface Change {
  input: StatementRateInput;
  key: string;
  before: string;
  after: string;
  books?: string;
}

/** An equity account's books amount at `start`, a credit as positive. */
async function booksAtStart(fyo: Fyo, account: string, start: string) {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit'],
    filters: {
      account,
      reverted: false,
      date: ['<', `${start}T00:00:00.000Z`],
    },
  })) as { debit: string; credit: string }[];
  let sum = fyo.pesa(0);
  for (const r of rows) sum = sum.add(fyo.pesa(r.credit).sub(r.debit));
  return sum.round(2);
}

export async function setVndStatementRatesByOwner(
  fyo: Fyo,
  input: VndStatementRatesInput,
  who: {
    approverId: string;
    approverKind: 'human' | 'delegate';
    reason: string;
  }
): Promise<{
  fiscalYear: { fromDate: string; toDate: string };
  changed: boolean;
  actionId: string | null;
  words: string;
}> {
  if (
    fyo.singles.SystemSettings?.countryCode !== 'vn' ||
    !fyo.schemaMap[VND_STATEMENT_RATE]
  )
    throw fieldError(
      prefix,
      `Statements in VND are for a company in Vietnam keeping its books in another currency. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  if (booksInVnd(fyo))
    throw fieldError(
      prefix,
      `This company keeps its books in VND, so its statements are in VND already. ${NOTHING}`,
      'BUSINESS_RULE_VIOLATION'
    );
  const fy = await fiscalYearOf(fyo, input.fiscalYear);
  const next: Omit<Change, 'before'>[] = [];
  const rateText = (field: string, v: string | null) => {
    const t = (v ?? '').trim();
    if (t && (!RATE.test(t) || !(Number(t) > 0)))
      throw fieldError(
        field,
        `"${t}" isn't a rate: give the đồng for one unit of the books' currency, a positive decimal string such as "25450" or "25450.5". ${NOTHING}`
      );
    return t;
  };
  for (const k of STATEMENT_YEAR_RATES) {
    const v = input[k];
    if (v === undefined) continue;
    next.push({ input: k, key: '', after: rateText(`${prefix}.${k}`, v) });
  }
  const days = new Set<string>();
  for (const [i, r] of (input.spotRates ?? []).entries()) {
    const field = `${prefix}.spotRates[${i}]`;
    if (days.has(r.date))
      throw fieldError(field, `${r.date} is given twice. ${NOTHING}`);
    days.add(r.date);
    if (r.date < fy.start || r.date > fy.end)
      throw fieldError(
        `${field}.date`,
        `${r.date} isn't in the fiscal year ${fy.start} – ${fy.end}: a movement's rate is saved with its own year. ${NOTHING}`
      );
    next.push({
      input: 'spotRate',
      key: r.date,
      after: rateText(`${field}.rate`, r.rate),
    });
  }
  const accounts = new Set<string>();
  for (const [i, e] of (input.equityAtStart ?? []).entries()) {
    const field = `${prefix}.equityAtStart[${i}]`;
    const code = e.account.trim();
    if (accounts.has(code))
      throw fieldError(field, `${code} is given twice. ${NOTHING}`);
    accounts.add(code);
    const found = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name', 'rootType', 'isGroup'],
      filters: { accountNumber: code },
    })) as { name: string; rootType: string; isGroup: unknown }[];
    const account = found[0];
    if (!account || account.rootType !== 'Equity' || account.isGroup)
      throw fieldError(
        `${field}.account`,
        `${code} isn't an equity account here (one that isn't a group, by its number). ${NOTHING}`
      );
    const amount = (e.amount ?? '').trim();
    if (amount && !DONG.test(amount))
      throw fieldError(
        `${field}.amount`,
        `"${amount}" isn't an amount in whole đồng (a credit balance as positive, e.g. "25000000000"). ${NOTHING}`
      );
    next.push({
      input: 'equityAtStart',
      key: code,
      after: amount,
      ...(amount
        ? { books: await booksAtStart(fyo, account.name, fy.start) }
        : {}),
    });
  }

  const saved = await savedStatementRates(fyo, fy.start);
  const current = new Map(saved.current.map((r) => [statementRateKey(r), r]));
  const changes: Change[] = [];
  for (const n of next) {
    const was = current.get(statementRateKey(n));
    const before = was?.value ?? '';
    const sameBooks = n.books === undefined || (was?.books ?? null) === n.books;
    if (before === n.after && sameBooks) continue;
    if (!before && !n.after) continue;
    changes.push({ ...n, before });
  }
  const fiscalYear = { fromDate: fy.start, toDate: fy.end };
  if (!changes.length)
    return {
      fiscalYear,
      changed: false,
      actionId: null,
      words: 'Nothing changed: these are the rates already saved.',
    };

  const actionId = await withDbTransaction(fyo, async () => {
    const id = await recordApproverAction(fyo, {
      action: SET_VND_STATEMENT_RATES_ACTION,
      approverId: who.approverId,
      approverKind: who.approverKind,
      reason: who.reason,
      detail: { fiscalYear, changed: changes },
    });
    for (const c of changes)
      await fyo.doc
        .getNewDoc(VND_STATEMENT_RATE, {
          fiscalYear: fy.start,
          input: c.input,
          key: c.key,
          value: c.after,
          books: c.books ?? null,
          approverId: who.approverId,
          reason: who.reason,
          actionId: id,
        })
        .sync();
    return id;
  });
  return {
    fiscalYear,
    changed: true,
    actionId,
    words: `Saved for the statements in VND of ${fy.start} – ${
      fy.end
    }: ${changes
      .map((c) => changeWords(c))
      .join('; ')}. Recorded as ${actionId}. Nothing was posted.`,
  };
}

const INPUT_WORDS: Record<StatementRateInput, string> = {
  closingRate: 'the closing rate',
  openingRate: 'the opening rate',
  averageRate: 'the average rate',
  comparativeAverageRate: "the year before's average rate",
  comparativeOpeningRate: "the year before's opening rate",
  spotRate: 'the rate on',
  equityAtStart: "the VND at the year's start of",
};

function changeWords(c: Change) {
  const what = c.key
    ? `${INPUT_WORDS[c.input]} ${c.key}`
    : INPUT_WORDS[c.input];
  const v = (x: string) =>
    !x
      ? 'none'
      : c.input === 'equityAtStart'
      ? `${formatRate(x)} đồng`
      : formatRate(x);
  if (!c.after) return `${what} cleared (it was ${v(c.before)})`;
  return c.before
    ? `${what} ${v(c.after)} (it was ${v(c.before)})`
    : `${what} ${v(c.after)}`;
}
