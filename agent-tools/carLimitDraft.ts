/**
 * Issue 381: the entry that moves a car's VAT over the limit into its price,
 * ready for create_draft_journal_entry. Never drafted by the answer or by the
 * return: only when the owner asks, and it posts by the usual approval.
 */
import type { Fyo } from 'fyo';
import { companyToday } from 'models/companyTimeZone';
import { getPeriodLock } from 'models/closing/periodLock';
import { ModelNameEnum } from 'models/types';
import { dongPerBook } from './carLimitEntries';
import type { CarLimitOnBill, PeriodCars, Span } from './carLimitReturn';
import { oversOf } from './carLimitReturn';
import { formatUnits, parseUnits, Units, WHOLE, ZERO } from './decimal';
import { ledgerDateToISO } from './money';
import { vatPeriod } from './tools/taxPeriod';

export interface CarLimitEntry {
  tool: 'create_draft_journal_entry';
  input: {
    date: string;
    userRemark: string;
    links: { schemaName: 'PurchaseInvoice'; name: string }[];
    lines: { account: string; debit?: string; credit?: string }[];
  };
  note: string;
}

const CENT = parseUnits('0.01')!;
const u = (v: unknown): Units => parseUnits(String(v ?? 0)) ?? ZERO;

async function leftOn(fyo: Fyo, account: string, day: string): Promise<Units> {
  let left = ZERO;
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'credit', 'date'],
    filters: { account, reverted: false },
  })) as { debit: unknown; credit: unknown; date: unknown }[])
    if ((ledgerDateToISO(r.date) ?? '') <= day)
      left += u(r.debit) - u(r.credit);
  return left;
}

export async function withCarEntry(
  fyo: Fyo,
  bills: CarLimitOnBill[],
  read: (p: Span) => Promise<PeriodCars>,
  foreignBooks: boolean
): Promise<(CarLimitOnBill & { carLimitEntry?: CarLimitEntry })[]> {
  const out = [];
  for (const b of bills) {
    const entry = await entryFor(fyo, b, read, foreignBooks);
    out.push(entry ? { ...b, carLimitEntry: entry } : b);
  }
  return out;
}

async function entryFor(
  fyo: Fyo,
  b: CarLimitOnBill,
  read: (p: Span) => Promise<PeriodCars>,
  foreignBooks: boolean
): Promise<CarLimitEntry | null> {
  let rest = parseUnits(b.toMove)!;
  if (rest === ZERO) return null;
  const own = vatPeriod(b.period);
  const { documents, rateOf } = await read(own);
  const bill = documents.find((d) => d.document === b.bill && !d.isReturn);
  const rate = foreignBooks
    ? await dongPerBook(fyo, b.bill, rateOf(b.bill)?.rate)
    : null;
  if (rate !== null) {
    if (rate <= ZERO) return null;
    rest = (((rest * WHOLE) / rate + CENT / 2n) / CENT) * CENT;
  }
  /** By the car's account and its VAT's: what is over the limit. */
  const pairs = new Map<string, { to: string; from: string; over: Units }>();
  for (const { line, over } of oversOf(b.cars, bill) ?? []) {
    if (over === ZERO) continue;
    const key = `${line.account}\u0000${line.vatAccount}`;
    const at = pairs.get(key) ?? {
      to: line.account,
      from: line.vatAccount,
      over: ZERO,
    };
    at.over += over;
    pairs.set(key, at);
  }
  // A part is moved already, and it can't be told of which.
  if (pairs.size > 1 && b.toMove !== b.amount) return null;
  const today = await companyToday(fyo);
  const { lockDate } = await getPeriodLock(fyo);
  // Only the date: in the bill's period while its return isn't filed, as the
  // books of a filed period stay as they are. A part of it is for today too:
  // something came after the bill's period.
  const inPeriod =
    !b.filed && b.toMove === b.amount && (!lockDate || own.toDate > lockDate);
  const date = inPeriod && own.toDate < today ? own.toDate : today;
  const lines: CarLimitEntry['input']['lines'] = [];
  const short: string[] = [];
  let left = pairs.size;
  for (const { to, from, over } of pairs.values()) {
    left -= 1;
    const part =
      left === 0
        ? rest
        : rate === null
        ? over
        : (((over * WHOLE) / rate + CENT / 2n) / CENT) * CENT;
    rest -= part;
    const amount = formatUnits(part);
    lines.push(
      { account: to, debit: amount },
      { account: from, credit: amount }
    );
    const has = await leftOn(fyo, from, date);
    if (has < part)
      short.push(
        `${from} has ${formatUnits(
          has > ZERO ? has : ZERO
        )} left on ${date}, less than the ${amount} this takes off it, as the VAT was set off against 33311 before. So the VAT to pay rises: the accountant has to say whether a second entry puts the amount from ${from} (debit) on 33311 (credit), linked to ${
          b.bill
        }. Don't draft that one unasked.`
      );
  }
  if (!lines.length) return null;
  const [no] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
    fields: ['invoiceSeries', 'invoiceNumber'],
    filters: { name: b.bill },
  })) as { invoiceSeries?: string | null; invoiceNumber?: string | null }[];
  // The supplier's number, where the bill has it.
  const theirs = no?.invoiceNumber
    ? `${[no.invoiceSeries, no.invoiceNumber].filter(Boolean).join(' ')} (${
        b.bill
      })`
    : b.bill;
  return {
    tool: 'create_draft_journal_entry',
    input: {
      date,
      userRemark: `Thuế GTGT không được khấu trừ của ô tô trên hóa đơn ${theirs}: phần giá vượt 1,6 tỷ đồng, tính vào nguyên giá`,
      links: [{ schemaName: 'PurchaseInvoice', name: b.bill }],
      lines,
    },
    note: [
      "Only when the owner asks for it. Pass it on unchanged; it is posted by the usual approval. It moves the VAT that can't be deducted into the car's price.",
      'If the owner says that the accountant wants it on an expense account, change only the debit account, to the one they name, and let the remark end in "tính vào chi phí". Never propose that yourself.',
      'The fixed asset register keeps the cost that the car was entered with: ask the accountant whether this belongs in it, and about depreciation that is booked already.',
      ...short,
    ].join(' '),
  };
}
