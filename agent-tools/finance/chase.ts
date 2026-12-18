/**
 * Issue 236 round 1 (spec 4.6): the invoices most worth a call this week,
 * in a fixed order an owner can check by hand. Read-only: it lists, and
 * never sends, drafts or changes anything.
 *
 * Groups, in this order:
 * - A, later than usual: more days overdue than the customer's delay used
 *   (or than 0);
 * - B, overdue within the customer's usual delay;
 * - C, due in asOf..asOf + horizonDays − 1 from a customer whose delay used
 *   is 7 days or more.
 * Within a group: outstanding, largest first; then days overdue, most
 * first; then the invoice name.
 *
 * Set apart before the list, from the drafts as they stand now (not as at
 * asOf): an invoice a draft payment, journal entry or credit note names
 * ("payment being recorded"); then, per customer in chase order, an
 * invoice its credit on account covers ("use the credit first"; company-
 * currency invoices only).
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { companyCurrency } from '../helpers';
import { Units, ZERO } from '../decimal';
import {
  addDays,
  Behaviour,
  BEHAVIOUR_DEFAULTS,
  compareNames,
  CustomerBehaviour,
  defaultsOut,
  delayUsed,
  money,
  OpenInvoice,
  openOut,
  paymentBehaviour,
  plFigure,
  stretchOut,
} from './behaviour';

type Row = Record<string, unknown>;
export type Group = 'A' | 'B' | 'C';

export const HORIZON_MIN = 1;
export const HORIZON_MAX = 90;
export const LIMIT_MIN = 1;
export const LIMIT_MAX = 20;

export interface ChaseArgs {
  asOf: string;
  limit?: number;
  horizonDays?: number;
}

interface Candidate {
  open: OpenInvoice;
  group: Group;
  creditLeft?: Units;
}

/** The group of an open invoice, or null when it isn't chased. */
export function groupOf(
  o: OpenInvoice,
  asOf: string,
  horizonDays: number
): Group | null {
  if (o.laterThanUsual) return 'A';
  if (o.daysOverdue >= 1) return 'B';
  const last = addDays(asOf, horizonDays - 1);
  if (
    o.dueDate >= asOf &&
    o.dueDate <= last &&
    o.delay.days >= BEHAVIOUR_DEFAULTS.dueSoonDelay
  )
    return 'C';
  return null;
}

const ORDER: Record<Group, number> = { A: 0, B: 1, C: 2 };
export function chaseOrder(a: Candidate, b: Candidate): number {
  return (
    ORDER[a.group] - ORDER[b.group] ||
    (a.open.outstanding < b.open.outstanding
      ? 1
      : a.open.outstanding > b.open.outstanding
      ? -1
      : 0) ||
    b.open.daysOverdue - a.open.daysOverdue ||
    compareNames(a.open.name, b.open.name)
  );
}

/** The invoices a draft names now, with the drafts naming each. */
async function beingRecorded(
  fyo: Fyo
): Promise<Map<string, { schemaName: string; name: string }[]>> {
  const out = new Map<string, { schemaName: string; name: string }[]>();
  const note = (invoice: string, schemaName: string, name: string) => {
    const list = out.get(invoice) ?? [];
    if (!list.some((x) => x.schemaName === schemaName && x.name === name))
      list.push({ schemaName, name });
    out.set(invoice, list);
  };
  const drafts = async (schema: string) =>
    new Set(
      (
        (await fyo.db.getAllRaw(schema, {
          fields: ['name'],
          filters: { submitted: false, cancelled: false },
        })) as Row[]
      ).map((r) => String(r.name))
    );
  const payments = await drafts(ModelNameEnum.Payment);
  for (const r of (await fyo.db.getAllRaw('PaymentFor', {
    fields: ['parent', 'referenceName'],
    filters: { referenceType: ModelNameEnum.SalesInvoice },
  })) as Row[])
    if (payments.has(String(r.parent)))
      note(String(r.referenceName), ModelNameEnum.Payment, String(r.parent));
  const entries = await drafts(ModelNameEnum.JournalEntry);
  for (const r of (await fyo.db.getAllRaw('JournalEntryAccount', {
    fields: ['parent', 'referenceName'],
    filters: { referenceType: ModelNameEnum.SalesInvoice },
  })) as Row[])
    if (entries.has(String(r.parent)))
      note(
        String(r.referenceName),
        ModelNameEnum.JournalEntry,
        String(r.parent)
      );
  for (const r of (await fyo.db.getAllRaw(ModelNameEnum.SalesInvoice, {
    fields: ['name', 'returnAgainst'],
    filters: { submitted: false, cancelled: false },
  })) as Row[])
    if (r.returnAgainst)
      note(String(r.returnAgainst), ModelNameEnum.SalesInvoice, String(r.name));
  for (const list of out.values())
    list.sort(
      (a, b) =>
        compareNames(a.schemaName, b.schemaName) || compareNames(a.name, b.name)
    );
  return out;
}

export interface Chase {
  behaviour: Behaviour;
  horizonDays: number;
  limit: number;
  list: Candidate[];
  more: number;
  chaseable: Candidate[];
  beingRecorded: (Candidate & { by: { schemaName: string; name: string }[] })[];
  useCreditFirst: (Candidate & { creditUsed: Units })[];
}

export async function chaseList(fyo: Fyo, args: ChaseArgs): Promise<Chase> {
  const { asOf } = args;
  const limit = args.limit ?? BEHAVIOUR_DEFAULTS.limit;
  const horizonDays = args.horizonDays ?? BEHAVIOUR_DEFAULTS.horizonDays;
  const behaviour = await paymentBehaviour(fyo, { asOf });

  const candidates: Candidate[] = [];
  for (const c of behaviour.customers)
    for (const o of c.open) {
      const group = groupOf(o, asOf, horizonDays);
      if (group) candidates.push({ open: o, group });
    }
  candidates.sort(chaseOrder);

  const drafts = await beingRecorded(fyo);
  const recorded: Chase['beingRecorded'] = [];
  const rest: Candidate[] = [];
  for (const x of candidates) {
    const by = drafts.get(x.open.name);
    if (by) recorded.push({ ...x, by });
    else rest.push(x);
  }

  // The credit on account, walked in chase order per customer.
  const credit = new Map<string, Units>(
    behaviour.customers.map((c: CustomerBehaviour) => [c.party, c.credit])
  );
  // Spec 03 4.6 (M3): first fit. An invoice the credit still unused covers
  // goes apart and uses it; one only partly covered stays and uses nothing.
  // After the walk, what is left is noted once, on the customer's first
  // partly covered invoice in chase order, so the credit is never shown
  // twice: set apart + the note = the credit.
  const covered: Chase['useCreditFirst'] = [];
  const chaseable: Candidate[] = [];
  const firstPartly = new Map<string, number>();
  for (const x of rest) {
    const left = credit.get(x.open.party) ?? ZERO;
    if (x.open.foreign || left <= 0n) {
      chaseable.push(x);
      continue;
    }
    if (x.open.outstanding <= left) {
      credit.set(x.open.party, left - x.open.outstanding);
      covered.push({ ...x, creditUsed: x.open.outstanding });
      continue;
    }
    if (!firstPartly.has(x.open.party))
      firstPartly.set(x.open.party, chaseable.length);
    chaseable.push(x);
  }
  for (const [party, i] of firstPartly) {
    const left = credit.get(party) ?? ZERO;
    if (left > 0n) chaseable[i] = { ...chaseable[i], creditLeft: left };
  }
  return {
    behaviour,
    horizonDays,
    limit,
    list: chaseable.slice(0, limit),
    more: Math.max(0, chaseable.length - limit),
    chaseable,
    beingRecorded: recorded,
    useCreditFirst: covered,
  };
}

/* ------------------------------------------------------------------ */
/* Output                                                              */
/* ------------------------------------------------------------------ */

const GROUP_LABEL: Record<Group, string> = {
  A: 'later than usual: more days overdue than this customer usually pays late (or than 0)',
  B: "overdue, within this customer's usual delay",
  C: 'due within horizonDays from a customer who usually pays 7 days late or more',
};

function itemOut(x: Candidate) {
  return {
    ...openOut(x.open),
    group: x.group,
    ...(x.creditLeft !== undefined ? { creditLeft: money(x.creditLeft) } : {}),
  };
}

const totalOf = (xs: Candidate[]) =>
  money(xs.reduce((a, x) => a + x.open.outstanding, ZERO));

export function chaseOut(fyo: Fyo, c: Chase) {
  const b = c.behaviour;
  const groups = Object.fromEntries(
    (['A', 'B', 'C'] as Group[]).map((g) => {
      const xs = c.chaseable.filter((x) => x.group === g);
      return [
        g,
        { label: GROUP_LABEL[g], count: xs.length, outstanding: totalOf(xs) },
      ];
    })
  );
  const warned = b.customers.filter((x) => x.stretch.status === 'warn');
  return {
    asOf: b.asOf,
    currency: companyCurrency(fyo),
    horizon: {
      days: c.horizonDays,
      fromDate: b.asOf,
      toDate: addDays(b.asOf, c.horizonDays - 1),
    },
    list: c.list.map(itemOut),
    more: c.more,
    groups,
    apart: {
      beingRecorded: {
        note: 'a draft payment, journal entry or credit note names it (the drafts as they stand now, not as at asOf)',
        count: c.beingRecorded.length,
        total: totalOf(c.beingRecorded),
        items: c.beingRecorded.map((x) => ({ ...itemOut(x), by: x.by })),
      },
      useCreditFirst: {
        note: "the customer's credit on account covers it (company-currency invoices only, in chase order)",
        count: c.useCreditFirst.length,
        total: totalOf(c.useCreditFirst),
        items: c.useCreditFirst.map((x) => ({
          ...itemOut(x),
          creditUsed: money(x.creditUsed),
        })),
      },
    },
    stretch: {
      warnings: warned.map((x) => ({
        party: x.party,
        ...stretchOut(x),
        open: money(x.open.reduce((a, o) => a + o.outstanding, ZERO)),
        overdue: money(
          x.open
            .filter((o) => o.daysOverdue > 0)
            .reduce((a, o) => a + o.outstanding, ZERO)
        ),
      })),
      notEnoughHistory: b.customers
        .filter((x) => x.stretch.status === 'notEnoughHistory')
        .map((x) => x.party),
    },
    company: {
      paidLateDays: plFigure(b.company)?.days ?? null,
      n: b.company.n,
      delayUsed: delayUsed(null, b.company),
    },
    formula: {
      order:
        'groups A, B, C; within a group: outstanding (company currency), largest first; then days overdue, most first; then the invoice name',
      groups: GROUP_LABEL,
      apart:
        '"payment being recorded" first (from the drafts as they stand now), then "use the credit first": per customer in chase order, an invoice whose outstanding is no more than the credit still unused goes apart and uses it; one only partly covered stays and uses none of it; after the walk, the credit still unused is noted once, as creditLeft on the first partly covered invoice of that customer (set apart + creditLeft = the credit)',
    },
    defaults: defaultsOut(b.lookbackDays),
  };
}
