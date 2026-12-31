/**
 * Issue 281: `keepsCost` beside the cancel of a stock document: the later
 * documents whose cost counted it and that keep that cost, because they can't
 * be made again (invoiced, a till's sale, returned, a closed month) or don't
 * have to be. Worked out by the core (models/inventory/costsTaken.ts), read
 * live, for display only: not in contentHash, the snapshot or the signature.
 *
 * On the request's answer, get_approval and the approver's page, and on the
 * cancel's own answer: a sale made since the approval is in that one too. Once
 * it is cancelled the first three say what that answer said (issue 467).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { creditFirst } from 'models/inventory/creditFirst';
import {
  amountText,
  KeepsCost,
  keepsOfCancel,
} from 'models/inventory/costsTaken';
import {
  invoicesBehind,
  labelOf,
  LaterDocument,
} from 'models/inventory/stockWorth';
import { companyToday } from 'models/companyTimeZone';
import { FiscalYear, fiscalYearOf } from 'models/fiscalYear';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';
import { withCheck } from './creditCheck';
import { moneyToString } from './money';
import { AgentCallStore } from './store';
import type { CostsOff, KeepsCostRow, LaterDocumentRow } from './viewTypes';

/** A bill too: its discount or its VAT may be in its goods' cost. */
const STOCK: string[] = [
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
  ModelNameEnum.StockMovement,
  ModelNameEnum.PurchaseInvoice,
];
/** The words name this many. */
const NAMED = 5;
/** A request's answer lists this many; the cancel's own lists all. */
const LISTED = 100;

export type KeepsCostSaid = {
  keepsCost?: KeepsCostRow[];
  /** How many there are, when `keepsCost` is only the first of them. */
  keepsCostCount?: number;
  /** What the costs of all of them are off by. */
  keepsCostOff?: CostsOff;
  /** What to tell the Human about them. */
  keepsCostNote?: string;
  /** Once it is cancelled: when, and the rest is what was said then. */
  keepsCostAt?: string;
};

/** A later document, as `details.cancelFirst` lists it. */
export function laterDocumentRow(
  d: LaterDocument,
  invoice?: string
): LaterDocumentRow {
  return {
    schemaName: d.referenceType,
    name: d.referenceName,
    date: d.date,
    cost: moneyToString(d.cost),
    lines: d.lines.map(({ batch, cost, ...l }) => ({
      ...l,
      ...(batch ? { batch } : {}),
      cost: moneyToString(cost),
    })),
    ...(d.through.length ? { via: d.through } : {}),
    ...(invoice ? { invoice } : {}),
  };
}

/** The same with the invoice each shipment is made again from. */
export async function laterDocumentRows(
  fyo: Fyo,
  documents: LaterDocument[]
): Promise<LaterDocumentRow[]> {
  const invoices = await invoicesBehind(fyo, documents);
  const credit = await creditFirst(
    fyo,
    documents.map((d) => ({
      schemaName: d.referenceType,
      name: d.referenceName,
    }))
  );
  return withCheck(
    documents.map((d) => laterDocumentRow(d, invoices.get(labelOf(d)))),
    credit
  );
}

type WentOut = Extract<KeepsCost, { why: 'GOODS_WENT_OUT' }>;

const PLACES = 'sales from the other place count with this value too';
const MADE = 'the goods made from it have this cost now';

/** What it would have cost without the cancelled document, in words. */
function withoutIt(fyo: Fyo, { cost, right, went }: WentOut): string {
  const money = (m: Money) => amountText(fyo, m.abs());
  const off = right && cost.sub(right);
  const amount = !off
    ? "which would have cost something else without it, by an amount Pacioli can't say"
    : off.isZero()
    ? 'which would have cost about the same without it'
    : `which would have cost about ${money(right)} without it: ${money(
        off
      )} too ${off.isNegative() ? 'low' : 'high'}`;
  const on = went === 'MOVED' ? PLACES : went === 'MADE' ? MADE : '';
  return `${amount}${on && ` (${on})`}, and needs nothing done again`;
}

/** `2026`, or `2026-2027` for a fiscal year over two. */
const yearName = ({ start, end }: FiscalYear) =>
  [...new Set([start.slice(0, 4), end.slice(0, 4)])].join('-');

/**
 * What the costs of all of `keeps` are off by, for sales and for goods used,
 * each only when every one of `keeps` is known and nothing carried it on; and
 * those of a year that is over, whose profit no later sale puts right.
 */
async function costsOff(
  fyo: Fyo,
  keeps: KeepsCost[]
): Promise<CostsOff | undefined> {
  const out = keeps.filter((k): k is WentOut => k.why === 'GOODS_WENT_OUT');
  if (!out.length) return undefined;
  const isKnown =
    out.length === keeps.length && out.every((k) => k.isWhole && k.right);
  const sum = (went: WentOut['went'], of: WentOut[]) => {
    const all = of
      .filter((k) => k.went === went)
      .reduce((a, k) => a.add(k.cost.sub(k.right!)), fyo.pesa(0));
    return all.isZero() ? undefined : moneyToString(all);
  };
  const sums = (of: WentOut[]) => {
    const [sold, used] = [sum('SOLD', of), sum('USED', of)];
    return { ...(sold ? { sold } : {}), ...(used ? { used } : {}) };
  };
  const { start } = await fiscalYearOf(fyo, await companyToday(fyo));
  const byYear = new Map<string, WentOut[]>();
  for (const k of out)
    if (k.date < start && (k.went === 'SOLD' || k.went === 'USED')) {
      const year = yearName(await fiscalYearOf(fyo, k.date));
      byYear.set(year, [...(byYear.get(year) ?? []), k]);
    }
  const earlier = [...byYear]
    .map(([year, of]) => ({ year, ...(isKnown ? sums(of) : {}) }))
    .filter((y) => !isKnown || Object.keys(y).length > 1);
  return {
    ...(isKnown ? sums(out) : {}),
    ...(earlier.length ? { earlier } : {}),
  };
}

/** No promise that it is right again. */
const LATER_SOLD =
  "Later sales can move the difference into the cost of goods sold, but they don't correct earlier periods.";
const LATER_USED =
  "What is sold or used later can carry the difference in its cost, but that doesn't correct earlier periods.";
const EVENS_OUT = `Check the remaining stock value against the combined cost of goods sold and used. The differences can offset each other. ${LATER_USED}`;

/** `off` in words, in place of `EVENS_OUT` where it says as much. */
function offWords(fyo: Fyo, off: CostsOff | undefined): string[] {
  const about = (m: string) => `about ${amountText(fyo, fyo.pesa(m).abs())}`;
  const isLow = (m: string) => fyo.pesa(m).isNegative();
  const way = (m: string, other = false) =>
    isLow(m) !== other ? 'low' : 'high';
  const { sold, used, earlier = [] } = off ?? {};
  const one = sold && used ? undefined : sold ?? used;
  return [
    ...(sold
      ? [
          `After the cancel, the cost of goods sold is ${about(sold)} too ${way(
            sold
          )} for now, and the profit as much too ${way(sold, true)}.`,
        ]
      : []),
    ...(used
      ? [
          `${
            sold ? 'The' : 'After the cancel, the'
          } cost of the goods used is ${about(used)} too ${way(used)} for now.`,
        ]
      : []),
    one
      ? `The stock left is too ${way(one, true)} by the same amount. ${
          sold ? LATER_SOLD : LATER_USED
        }`
      : EVENS_OUT,
    ...earlier.flatMap(({ year, sold, used }) =>
      [
        ...(sold ? [`Of the cost of goods sold, ${about(sold)} is`] : []),
        ...(used ? [`Of the cost of the goods used, ${about(used)} is`] : []),
        ...(sold ?? used ? [] : ['Some of these documents are']),
      ].map(
        (of) =>
          `${of} in ${year}, which is over: later sales don't put that year right. Ask the accountant before the accounts or the tax return for ${year} are filed.`
      )
    ),
  ];
}

/** Why `k` keeps its cost, after its name; nothing without a known reason. */
function because(fyo: Fyo, k: KeepsCost): string {
  switch (k.why) {
    case 'INVOICED':
      return `which stays because it was invoiced (${k.invoices.join(', ')})`;
    case 'TILL_SALE':
      return 'which stays because it is a sale at the till';
    case 'RETURNED':
      return 'which stays because goods of it were returned';
    case 'CLOSED':
      return `which stays because the books are closed up to ${k.lockDate}`;
    case 'USED_BY':
      return k.by
        ? `which keeps its cost because its goods went on into ${k.by}, which stays`
        : '';
    case 'CAME_THROUGH':
      return k.by
        ? `which keeps its cost because its goods came through ${k.by}, which stays`
        : '';
    case 'BILL_STANDS':
      return `which stays because ${k.by}, which stays, put its ${
        k.puts
      } where this document sent the goods (${k.because.replace(/\.$/, '')})`;
    case 'GOODS_WENT_OUT':
      return withoutIt(fyo, k);
  }
}

export function keepsCostRow(k: KeepsCost): KeepsCostRow {
  return {
    ...laterDocumentRow(k),
    why: k.why,
    ...(k.why === 'INVOICED' ? { invoices: k.invoices } : {}),
    ...(k.why === 'CLOSED' ? { lockDate: k.lockDate } : {}),
    ...('by' in k && k.by ? { by: k.by } : {}),
    ...(k.why === 'GOODS_WENT_OUT'
      ? {
          went: k.went,
          ...(k.right
            ? {
                costWithout: moneyToString(k.right),
                off: moneyToString(k.cost.sub(k.right)),
              }
            : {}),
        }
      : {}),
  };
}

/**
 * `{ keepsCost, keepsCostNote }`; nothing when no document keeps its cost.
 * `done`: the cancel's own answer, which names every one of them.
 */
export async function saidKeepsCost(
  doc: Doc,
  keeps: KeepsCost[],
  done = false
): Promise<KeepsCostSaid> {
  if (!keeps.length) return {};
  const { fyo } = doc;
  const label = `${doc.schemaName} ${String(doc.name)}`;
  const n = keeps.length;
  const named = keeps
    .slice(0, NAMED)
    .map((k) =>
      [labelOf(k), amountText(fyo, k.cost), because(fyo, k)]
        .filter(Boolean)
        .join(', ')
    );
  const off = await costsOff(fyo, keeps);
  const more = n > NAMED ? `; and ${n - NAMED} more` : '';
  const note = [
    `${n} later ${
      n > 1 ? 'documents keep costs' : 'document keeps a cost'
    } that counted ${label}: ${named.join('; ')}${more}.`,
    ...offWords(fyo, off),
    // What went out comes back with the cancel: then some are left.
    ...(keeps.every((k) => k.why === 'GOODS_WENT_OUT')
      ? []
      : [
          'If no goods are left, that amount stays on the stock account until more come in: ask the accountant about it before the year end.',
        ]),
    "A journal entry alone can't change the cost that Pacioli carries in stock.",
    'If goods will be left at the year end, ask the accountant whether to take the stock out and bring it back at its right prices.',
    done ? 'Tell the Human.' : 'Tell the Human before they decide.',
  ].join(' ');
  const listed = done ? keeps : keeps.slice(0, LISTED);
  return {
    keepsCost: listed.map(keepsCostRow),
    ...(listed.length < n ? { keepsCostCount: n } : {}),
    ...(off && Object.keys(off).length ? { keepsCostOff: off } : {}),
    keepsCostNote: note,
  };
}

/**
 * Once it is cancelled its stock entries are gone, and nothing can be worked
 * out again: what the cancel's own answer said then, as it is stored.
 */
async function saidAtCancel(fyo: Fyo, key: string): Promise<KeepsCostSaid> {
  const call = await new AgentCallStore(fyo).get(key);
  const said = (call?.response ?? {}) as KeepsCostSaid;
  if (call?.tool !== 'cancel_document' || !said.keepsCost?.length) return {};
  const { keepsCost, keepsCostOff, keepsCostNote } = said;
  return {
    keepsCost: keepsCost.slice(0, LISTED),
    ...(keepsCost.length > LISTED ? { keepsCostCount: keepsCost.length } : {}),
    ...(keepsCostOff ? { keepsCostOff } : {}),
    keepsCostNote,
    ...(call.completedAt ? { keepsCostAt: call.completedAt } : {}),
  };
}

/** The same for an approval's answer, before its cancel and after it. */
export async function withKeepsCost(
  fyo: Fyo,
  approval: {
    schemaName: string;
    name: string;
    action?: string;
    status?: string;
    consumedByKey?: string | null;
  }
): Promise<KeepsCostSaid> {
  const { schemaName, name, action, status, consumedByKey } = approval;
  if (
    action !== 'cancel' ||
    !STOCK.includes(schemaName) ||
    status === 'rejected' ||
    status === 'superseded' ||
    !(await fyo.db.exists(schemaName, name))
  )
    return {};
  if (consumedByKey) return saidAtCancel(fyo, consumedByKey);
  const doc = await fyo.doc.getDoc(schemaName, name, {
    skipDocumentCache: true,
  });
  return saidKeepsCost(doc, await keepsOfCancel(doc));
}
