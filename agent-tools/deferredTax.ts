/**
 * Issue 319, Vietnam: a schedule's income beside tax on revenue. Tax by
 * revenue on the source's day: spreading takes the income out of the month
 * whose tax it belongs to. Tax by revenue only later: the months after the
 * change may have had their VAT already (said where Pacioli sees it), and had
 * no income tax yet.
 *
 * Only said, for the agent and on each month's approval. No figure changes.
 */
import type { Fyo } from 'fyo';
import { allocationSchedules } from 'models/allocations/allocations';
import type { ScheduleRow } from 'models/allocations/allocations';
import {
  incomeTaxChangedWords,
  spreadBeforeWords,
  taxBeforeUnknownWords,
  vatChangedWords,
  vatNotSeenWords,
} from 'models/allocations/deferredWords';
import type { TaxSource } from 'models/allocations/deferredWords';
import { isVietnamCompany } from 'models/baseModels/Invoice/vietnamInvoice';
import { microTaxGroupOn } from 'models/microTaxGroup';
import { amountIn, dayIn } from 'models/fixedAssets/reconciliation';
import { organizationTypeOn } from 'models/organizationType';
import { monthEndOf } from 'models/schedules/monthRoom';
import { ModelNameEnum } from 'models/types';
import { vatMethodOn } from 'models/vatMethod';
import type { Money } from 'pesa';
import { taxOnRevenueOn } from './taxOnRevenue';
import { outputVatAccounts } from './vatOnDirectSale';

type Words = ReturnType<typeof vatChangedWords>;
type About = Pick<
  ScheduleRow,
  | 'kind'
  | 'sourceType'
  | 'sourceName'
  | 'sourceDate'
  | 'openingDate'
  | 'balanceAccount'
>;

/** The day an answer in force on `day` counts from. */
async function sinceOf(
  fyo: Fyo,
  tax: 'vat' | 'income',
  day: string
): Promise<string> {
  const micro = (await organizationTypeOn(fyo, day)) === 'micro';
  const from = micro
    ? (await microTaxGroupOn(fyo, day)).inForce?.effectiveFrom
    : tax === 'vat'
    ? (await vatMethodOn(fyo, day)).inForce?.effectiveFrom
    : // A cooperative's answer is for a year.
      `${day.slice(0, 4)}-01-01`;
  return from ?? day;
}

const nextMonth = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
};

/** What the income was booked on; null: before these books. */
const sourceOf = (s: About): TaxSource | null =>
  s.sourceName
    ? {
        kind: s.sourceType === ModelNameEnum.SalesInvoice ? 'invoice' : 'entry',
        name: s.sourceName,
      }
    : null;

/**
 * Is there output VAT on it? On an invoice: on each of its lines on `account`.
 * An entry's lines don't say what its VAT is for.
 */
async function showsVat(
  fyo: Fyo,
  source: TaxSource,
  account: string
): Promise<boolean> {
  const accounts = await outputVatAccounts(fyo);
  const parent = source.name;
  if (source.kind === 'invoice') {
    const lines = (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoiceItem, {
      fields: ['tax'],
      filters: { parent, account },
    })) as { tax?: string | null }[];
    const codes = lines.map((l) => String(l.tax ?? ''));
    const charged = new Set(
      (
        (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
          fields: ['parent', 'account', 'rate'],
          filters: { parent: ['in', codes] },
        })) as { parent: string; account?: string; rate?: number }[]
      )
        .filter((d) => accounts.has(String(d.account)) && Number(d.rate) > 0)
        .map((d) => d.parent)
    );
    return !!codes.length && codes.every((c) => charged.has(c));
  }
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['account', 'debit', 'credit'],
      filters: { parent },
    })) as { account?: string; debit?: string; credit?: string }[]
  ).some(
    (r) =>
      accounts.has(String(r.account)) &&
      fyo.pesa(r.credit ?? 0).gt(fyo.pesa(r.debit ?? 0))
  );
}

/** The sentences for income spread until `to`, or null. */
export async function deferredTaxNote(
  fyo: Fyo,
  s: About,
  to: string,
  /** The month's; null: when the schedule is made. */
  amount: Money | null
): Promise<Words[] | null> {
  const from = s.openingDate || s.sourceDate;
  if (s.kind !== 'Deferred Revenue' || !from || !isVietnamCompany(fyo))
    return null;
  const then = await taxOnRevenueOn(fyo, from);
  const out: Words[] = [];
  // A household business or a landlord: one tax, on revenue.
  if (then.vat && then.income === null && !then.unknown.length)
    return [spreadBeforeWords('one')];
  if (then.vat || then.income)
    out.push(
      spreadBeforeWords(
        then.vat && then.income ? 'both' : then.vat ? 'vat' : 'income'
      )
    );
  const source = sourceOf(s);
  const now = await taxOnRevenueOn(fyo, to);
  for (const tax of ['vat', 'income'] as const) {
    if (!now[tax] || then[tax]) continue;
    let month = from.slice(0, 7);
    while (
      monthEndOf(month) < to &&
      !(await taxOnRevenueOn(fyo, monthEndOf(month)))[tax]
    )
      month = nextMonth(month);
    const since = await sinceOf(
      fyo,
      tax,
      monthEndOf(month) < to ? monthEndOf(month) : to
    );
    const change = {
      since: (l: 'en' | 'vi' | 'pl') => dayIn(since, l),
      amount: amount && ((l: 'en' | 'vi' | 'pl') => amountIn(fyo, amount, l)),
    };
    if (then[tax] === null) out.push(taxBeforeUnknownWords(tax, change));
    else if (tax === 'income')
      out.push(incomeTaxChangedWords({ ...change, source }));
    else if (source && (await showsVat(fyo, source, s.balanceAccount)))
      out.push(vatChangedWords({ ...change, source }));
    else out.push(vatNotSeenWords({ ...change, source }));
  }
  return out.length ? out : null;
}

/** A month of income in advance among revenue that has no kind of business. */
export interface SpreadIncome {
  /** The journal entry; it has no item to give a business line. */
  entry: string;
  words: Words[];
  /** The entry and what the income was booked on: what the words name. */
  documents: { schemaName: string; name: string }[];
}

/** By journal entry: those that book such a month and need the sentences. */
export async function spreadIncomeOf(
  fyo: Fyo,
  entries: { name: string; date: string }[]
): Promise<Map<string, SpreadIncome>> {
  const out = new Map<string, SpreadIncome>();
  if (!entries.length) return out;
  const lines = (
    (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
      fields: ['parent', 'account', 'debit', 'credit', 'allocationSchedule'],
      filters: { parent: ['in', entries.map((e) => e.name)] },
    })) as Record<string, unknown>[]
  ).filter((l) => l.allocationSchedule);
  if (!lines.length) return out;
  const schedules = new Map(
    (await allocationSchedules(fyo)).map((s) => [s.name, s])
  );
  const m = (v: unknown) => fyo.pesa(String(v || 0));
  for (const { name, date } of entries) {
    const words: Words[] = [];
    const documents = [
      { schemaName: ModelNameEnum.JournalEntry as string, name },
    ];
    const mine = lines.filter((l) => l.parent === name);
    for (const id of new Set(mine.map((l) => String(l.allocationSchedule)))) {
      const s = schedules.get(id);
      if (!s) continue;
      const amount = mine
        .filter(
          (l) => l.allocationSchedule === id && l.account === s.targetAccount
        )
        .reduce((a, l) => a.add(m(l.credit)).sub(m(l.debit)), fyo.pesa(0));
      const said = await deferredTaxNote(fyo, s, date, amount);
      if (!said) continue;
      words.push(...said);
      if (s.sourceType && s.sourceName)
        documents.push({ schemaName: s.sourceType, name: s.sourceName });
    }
    if (words.length) out.set(name, { entry: name, words, documents });
  }
  return out;
}
