/**
 * Issue 310: "their own transactions only". What a question to this person may
 * be about, and what the message names of it. Read from the books each time:
 * when the question is written, and again when the message is given out.
 */
import type { Fyo } from 'fyo';
import {
  BankLine,
  getBankLine,
  suggestMatches,
} from 'models/bank/bankStatement';
import { BankError } from 'models/bank/errors';
import { postedPayrollRuns } from 'models/payroll/payrollRun';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { storedCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { zelleCounterparty } from '../imports/paymentApps';
import { partyNamed } from '../partyNamed';
import type { AboutDocument, AboutLine, DocumentKind } from './message';
import { fold } from './sentence';
import type { AskPerson } from './viewTypes';

export const ABOUT_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'BankStatementLine',
] as const;
export type AboutType = typeof ABOUT_TYPES[number];
export interface AboutRef {
  type: AboutType;
  name: string;
}

export interface About {
  facts: Omit<AboutDocument, 'sentence'> | Omit<AboutLine, 'sentence'>;
  /** Of a bank line: what the agent mustn't repeat. */
  bankText?: { description: string; counterparty: string };
  /** The first part of `theirNumber`, where it has two. */
  series?: string;
}

type Row = Record<string, unknown>;

const no = (ref: AboutRef, why: string, message: string) =>
  new AgentToolError(
    'NOT_THEIR_TRANSACTION',
    `${ref.type} ${ref.name}: ${message} Nothing was written and nobody is asked.`,
    { field: 'about', why }
  );

/** Throws NOT_THEIR_TRANSACTION, with the way on where there is one. */
export async function aboutFor(
  fyo: Fyo,
  person: AskPerson,
  ref: AboutRef
): Promise<About> {
  if (person.party === null) {
    if (ref.type !== 'BankStatementLine')
      throw no(
        ref,
        'companyPerson',
        `${person.person} is a person of this company, who may be asked only about unexplained lines of the bank accounts that the owner named for them.`
      );
    return aboutLine(fyo, person, ref);
  }
  if (ref.type === 'BankStatementLine')
    throw no(
      ref,
      'partyLine',
      `a customer or supplier isn't asked about a bank line. If the line is matched to a payment of theirs, ask about that payment.`
    );
  return aboutDocument(fyo, person.party, ref);
}

/* ---- a document of the party ---- */

async function rowOf(fyo: Fyo, ref: AboutRef): Promise<Row> {
  const [row] = await fyo.db.getAllRaw(ref.type, {
    fields: ['*'],
    filters: { name: ref.name },
  });
  if (!row) throw no(ref, 'missing', 'there is no such record.');
  return row;
}

const words = (...parts: unknown[]) =>
  parts
    .map((p) => (typeof p === 'string' ? p.trim() : ''))
    .filter(Boolean)
    .join(' ');
const dayOf = (v: unknown) => storedCalendarDate(v as string | Date) ?? '';

async function aboutDocument(
  fyo: Fyo,
  party: string,
  ref: AboutRef
): Promise<About> {
  const row = await rowOf(fyo, ref);
  if (row.party !== party)
    throw no(ref, 'otherParty', `it isn't a document of ${party}.`);
  if (row.cancelled)
    throw no(ref, 'cancelled', 'it is cancelled, so there is nothing to ask.');
  const { series, number } = await numberTheyKnow(fyo, ref, row);
  const theirNumber = words(series, number) || null;
  if (!row.submitted && (ref.type !== 'PurchaseInvoice' || !theirNumber))
    throw no(
      ref,
      'draft',
      "it is a draft. Only a supplier's bill may be asked about before it is posted, and only with the supplier's own number on it."
    );
  const amount = amountOf(fyo, ref, row);
  return {
    facts: {
      documentKind: kindOf(ref, row),
      theirNumber,
      ownNumber: ref.name,
      documentDate:
        (ref.type === 'PurchaseInvoice' && dayOf(row.invoiceDate)) ||
        dayOf(row.date),
      amount:
        row.submitted &&
        CURRENCY.test(amount.currency) &&
        !(await paidInAnotherCurrency(fyo, ref))
          ? amount
          : null,
    },
    ...(series ? { series } : {}),
  };
}

/** A currency can be added with any name. */
const CURRENCY = /^[A-Z]{3,5}$/;

function kindOf(ref: AboutRef, row: Row): DocumentKind {
  if (ref.type === 'Payment')
    return row.paymentType === 'Receive' ? 'theirPayment' : 'ourPayment';
  const note = !!row.returnAgainst;
  return ref.type === 'SalesInvoice'
    ? note
      ? 'ourCreditNote'
      : 'ourInvoice'
    : note
    ? 'theirCreditNote'
    : 'theirInvoice';
}

function amountOf(fyo: Fyo, ref: AboutRef, row: Row) {
  const money = (v: unknown) => fyo.pesa((v ?? 0) as string);
  const own = String(fyo.singles.SystemSettings?.currency ?? '');
  // Of a payment, what moved: without the part written off.
  return ref.type === 'Payment'
    ? {
        value: money(row.amount).sub(money(row.writeoff)).store,
        currency: own,
      }
    : {
        value: money(row.grandTotal).store,
        currency: String(row.currency || own),
      };
}

/** Its amount is in the books' currency: they don't know it so. */
async function paidInAnotherCurrency(
  fyo: Fyo,
  ref: AboutRef
): Promise<boolean> {
  if (ref.type !== 'Payment') return false;
  const own = String(fyo.singles.SystemSettings?.currency ?? '');
  const of = await fyo.db.getAllRaw('PaymentFor', {
    fields: ['referenceType', 'referenceName'],
    filters: { parent: ref.name },
  });
  for (const { referenceType, referenceName } of of) {
    const type = String(referenceType);
    if (type !== 'SalesInvoice' && type !== 'PurchaseInvoice') continue;
    const [invoice] = await fyo.db.getAllRaw(type, {
      fields: ['currency'],
      filters: { name: String(referenceName) },
    });
    if (invoice?.currency && invoice.currency !== own) return true;
  }
  return false;
}

/** On a payment there is none: what the bank wrote isn't theirs to know. */
async function numberTheyKnow(
  fyo: Fyo,
  ref: AboutRef,
  row: Row
): Promise<{ series: string; number: string }> {
  const of = (number: unknown, series: unknown = '') => ({
    series: words(series),
    number: words(number),
  });
  if (ref.type === 'Payment') return of('');
  const vietnamese = row.invoiceNumber
    ? of(String(row.invoiceNumber), row.invoiceSeries)
    : null;
  if (ref.type === 'PurchaseInvoice')
    return vietnamese ?? of(row.supplierReference);
  const [issued] = await fyo.db.getAllRaw(ModelNameEnum.EInvoiceIssue, {
    fields: ['series', 'number'],
    filters: { invoice: ref.name, status: 'issued' },
    orderBy: 'created',
    order: 'desc',
    limit: 1,
  });
  return issued?.number
    ? of(String(issued.number), issued.series)
    : vietnamese ?? of(ref.name);
}

/* ---- an unexplained line of the company's own bank account ---- */

const ASK_OWNER = 'Ask the owner here';

async function aboutLine(
  fyo: Fyo,
  person: AskPerson,
  ref: AboutRef
): Promise<About> {
  const line = await lineOf(fyo, ref);
  const account = person.accounts.find((a) => a.account === line.account);
  if (!account)
    throw no(
      ref,
      'otherAccount',
      `the owner hasn't named its bank account for ${person.person}. ${ASK_OWNER}.`
    );
  if (line.status !== 'Unreconciled' || line.payment || line.journalEntry)
    throw no(ref, 'explained', 'it is matched already, or it has a draft.');
  if (line.kind === 'Fee' || line.kind === 'Transfer')
    throw no(ref, 'explained', 'it is a fee or a transfer.');
  if (await looksLikePay(fyo, line))
    throw no(
      ref,
      'pay',
      `it may be somebody's pay, which goes to nobody else. ${ASK_OWNER}.`
    );
  const counterparty =
    line.counterparty || zelleCounterparty(line.description) || '';
  if (counterparty && (await partyNamed(fyo, counterparty)))
    throw no(
      ref,
      'knownParty',
      `the other side is a customer or supplier in the books. ${ASK_OWNER}, or draft the payment first.`
    );
  if ((await suggestMatches(fyo, line.name)).length)
    throw no(
      ref,
      'candidate',
      'suggest_matches has a document that fits it. Look at that first.'
    );
  const amount = (line.currency && line.foreignAmount) || line.amount;
  const currency =
    line.currency ?? String(fyo.singles.SystemSettings?.currency ?? '');
  if (amount.isZero() || !CURRENCY.test(currency))
    throw no(ref, 'noAmount', 'it has no amount.');
  return {
    facts: {
      lineDate: line.date,
      lineAmount: { value: amount.abs().store, currency },
      direction: amount.isNegative() ? 'out' : 'in',
      accountEnd: account.end,
    },
    bankText: { description: line.description, counterparty },
  };
}

async function lineOf(fyo: Fyo, ref: AboutRef): Promise<BankLine> {
  try {
    return await getBankLine(fyo, ref.name);
  } catch (err) {
    if (err instanceof BankError && err.code === 'BANK_LINE_NOT_FOUND')
      throw no(ref, 'missing', 'there is no such record.');
    throw err;
  }
}

/** "Số lượng", "chất lượng" and others have the same letters as "lương". */
const PAY =
  /(?<!\b(?:chat|so|khoi|nang|dung|trong|san|luu) ?)luong|thuong (?:tet|thang|quy|nam|nv|nhan vien)|\b(?:salar(?:y|ies)|payroll|wages?|paycheck|payslip|bonus(?:es)?)\b|wynagrodz|\bpensj|\bplac[ae]\b|\bpremi[aei]\b/;
/** finance-architect's: under other names, to the owners, or to be estimated from. */
const PAY_TOO = [
  /\btien thuong\b|\bthuong (?:cuoi nam|kpi)\b/,
  /\b(?:phu cap|tro cap|thu lao|hoa hong|bhxh|bhyt|bhtn|tncn|co tuc|chia loi nhuan)\b/,
  /\b(?:commissions?|severance|pensions?|dividends?|cpf|director'?s? fees?)\b/,
  /\b(?:zus|pit ?-?4r?|dywidend\p{L}*|umow[aey] (?:zlecen\p{L}*|o dzielo)|wyplat[ay] za)\b/u,
];
/** Whoever is paid on the 5th may have it in the bank before the run is in. */
const RUNS_BEFORE = 62;
const RUNS_AFTER = 31;

const moveDays = (day: string, by: number) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
};

/**
 * By its words, or because the amount is one of a payroll run's of about two
 * months: a total of a column, or a person's where the run keeps those.
 * Pay under other words, without a run in Pacioli, isn't recognised.
 */
async function looksLikePay(fyo: Fyo, line: BankLine): Promise<boolean> {
  const text = fold(`${line.description} ${line.reference}`);
  if ([PAY, ...PAY_TOO].some((words) => words.test(text))) return true;
  // Runs are in the company's currency.
  if (line.currency) return false;
  const paid: Money = line.amount.abs();
  const runs = await postedPayrollRuns(
    fyo,
    moveDays(line.date, -RUNS_BEFORE),
    moveDays(line.date, RUNS_AFTER)
  );
  return runs.some((run) =>
    [
      ...run.columns.map((c) => c.total),
      ...Object.values(run.employeeTotals ?? {}).flatMap((t) =>
        Object.values(t)
      ),
    ].some((total) => fyo.pesa(total).abs().eq(paid))
  );
}
