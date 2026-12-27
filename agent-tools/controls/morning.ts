/**
 * Issue 308: which control findings are new to the owner, in what order they
 * are told, and which of them comes first.
 *
 * Reading a year of books takes a while, so it is done in turns of the queue
 * (`readFindings`), before the one turn that compares and writes
 * (tools/ownerReports.ts). What changed in between is asked there again.
 *
 * Duplicates are read over all dates: a copy that is entered today can carry an
 * old one, and the rule reads every bill anyway. Entries and prices: 365 days.
 */
import type { Fyo } from 'fyo';
import { companyTodaySync } from 'models/companyTimeZone';
import { ModelNameEnum } from 'models/types';
import { formatUnits, parseUnits, Units, ZERO } from '../decimal';
import { companyCurrency } from '../helpers';
import { invoiceSettlements } from '../invoiceSettlements';
import type { Notice, NoticeThing } from '../ownerNotices';
import { serialized } from '../writeQueue';
import { answersByFingerprint, withAnswers } from './answers';
import {
  DUPLICATE_BILL,
  DUPLICATE_PAYMENT,
  duplicatesForPeriod,
  Finding,
  openDuplicatesFor,
  SubjectDoc,
} from './duplicates';
import {
  journalForPeriod,
  UNSUPPORTED_MANUAL_JE,
  UNUSUAL_PAIR,
} from './journal';
import { PRICE_CREEP, pricesForPeriod } from './prices';

export const TELL_OWNER = 'tellOwner';
export const TELL = ['paidTwice', 'all'] as const;
export type Tell = typeof TELL[number];
export type TellLanguage = 'en' | 'vi';
export interface TellOwner {
  what: Tell;
  language: TellLanguage;
  /** When the owner turned it on, and how many were set aside since. */
  since?: string;
  aside?: number;
}

/** What the owner chose; null: nothing. One that can't be read is nothing. */
export async function readTellOwner(
  fyo: Fyo
): Promise<{ tell: TellOwner | null; unreadable: boolean }> {
  const rows = await fyo.db.getSingleValues({
    fieldname: TELL_OWNER,
    parent: ModelNameEnum.SystemSettings,
  });
  const stored = str(rows[0]?.value);
  if (!stored) return { tell: null, unreadable: false };
  try {
    const tell = JSON.parse(stored) as TellOwner;
    if (
      TELL.includes(tell.what) &&
      (tell.language === 'en' || tell.language === 'vi')
    )
      return { tell, unreadable: false };
  } catch {
    // Said below.
  }
  return { tell: null, unreadable: true };
}
export const tellOwner = async (fyo: Fyo): Promise<TellOwner | null> =>
  (await readTellOwner(fyo)).tell;

/** The order (finance-architect): what can still cost money comes first. */
export const LINE = {
  sameBillBothPaid: 1,
  paymentsAlike: 2,
  sameBillPosted: 3,
  billsAlikePosted: 4,
  sameBillDraft: 5,
  billsAlikeDraft: 6,
  priceRise: 7,
  noSupport: 8,
  unusualPair: 9,
} as const;

/** A finding with what the order and the comparison need. */
export interface Told {
  finding: Finding;
  line: number;
  /** What is at stake, in the company's currency. */
  stake: Units;
  thing: NoticeThing;
}

/** What a row keeps of a finding, to compare a later one with. */
interface Basis {
  strength?: string;
  /** A price rise: two items of one bill are two things. */
  item?: string;
  docs: { name: string; state: SubjectDoc['state']; paid?: true }[];
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));
const units = (v: unknown) => parseUnits(v) ?? ZERO;
const abs = (u: Units) => (u < ZERO ? -u : u);
const isLive = (d: { state: string }) =>
  d.state === 'draft' || d.state === 'posted';

function lineOf(f: Finding, paid: Set<string>): number {
  if (f.rule === DUPLICATE_PAYMENT) return LINE.paymentsAlike;
  if (f.rule === PRICE_CREEP) return LINE.priceRise;
  if (f.rule === UNSUPPORTED_MANUAL_JE) return LINE.noSupport;
  if (f.rule === UNUSUAL_PAIR) return LINE.unusualPair;
  const posted = f.subject.filter((s) => s.state === 'posted');
  if (f.strength !== 'exact')
    return posted.length > 1 ? LINE.billsAlikePosted : LINE.billsAlikeDraft;
  if (posted.length < 2) return LINE.sameBillDraft;
  return posted.filter((s) => paid.has(s.name)).length > 1
    ? LINE.sameBillBothPaid
    : LINE.sameBillPosted;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The bills with money on them: a payment, or an entry that settles them. */
async function paidOf(fyo: Fyo, bills: string[]): Promise<Set<string>> {
  const out = new Set<string>();
  for (const name of bills) {
    const { settlements } = await invoiceSettlements(
      fyo,
      ModelNameEnum.PurchaseInvoice,
      name
    );
    if (settlements.some((s) => s.kind === 'payment' || s.kind === 'journal'))
      out.add(name);
  }
  return out;
}

/** Whether all that an entry credits is a bank or cash account. */
async function isMoneyOut(fyo: Fyo, entry: string): Promise<boolean> {
  const lines = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntryAccount, {
    fields: ['account', 'credit'],
    filters: { parent: entry },
  })) as Record<string, unknown>[];
  const credited = lines.filter((l) => units(l.credit) > ZERO);
  for (const l of credited) {
    const type = await fyo.getValue(
      ModelNameEnum.Account,
      str(l.account),
      'accountType'
    );
    if (type !== 'Bank' && type !== 'Cash') return false;
  }
  return credited.length > 0;
}

/**
 * Issue 308 (finance-architect): what was paid on all of `bills`, less the
 * largest of them. Null when that can't be said: in several currencies, or
 * when something else than money settled a part (a debit note, a write-off,
 * an entry against another account).
 */
export async function paidTogether(
  fyo: Fyo,
  bills: string[]
): Promise<PaidTogether | null> {
  const own = companyCurrency(fyo);
  let currency: string | null = null;
  let sum = ZERO;
  let largest = ZERO;
  for (const name of bills) {
    const [bill] = (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['grandTotal', 'currency'],
      filters: { name },
    })) as Record<string, unknown>[];
    if (!bill) return null;
    const its = str(bill.currency) || own;
    if (currency !== null && currency !== its) return null;
    currency = its;
    const total = abs(units(bill.grandTotal));
    if (total > largest) largest = total;
    const { settlements } = await invoiceSettlements(
      fyo,
      ModelNameEnum.PurchaseInvoice,
      name
    );
    for (const s of settlements) {
      if (s.kind === 'revaluation') continue;
      if (s.kind === 'payment') {
        const [p] = (await fyo.db.getAllRaw(ModelNameEnum.Payment, {
          fields: ['writeoff'],
          filters: { name: str(s.name) },
        })) as Record<string, unknown>[];
        if (its !== own || !p || units(p.writeoff) !== ZERO) return null;
      } else if (s.kind !== 'journal' || !(await isMoneyOut(fyo, str(s.name))))
        return null;
      const paid = units(its === own ? s.amount : s.foreignAmount);
      if (paid <= ZERO) return null;
      sum += paid;
    }
  }
  if (!currency || sum === ZERO) return null;
  return {
    sum: formatUnits(sum),
    tooMuch: sum > largest ? formatUnits(sum - largest) : '0',
    currency,
  };
}

/** Each bill's total and rate, in the company's currency. */
async function moneyOf(fyo: Fyo, bills: string[]) {
  const out = new Map<string, { total: Units; rate: number }>();
  for (let i = 0; i < bills.length; i += 500)
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.PurchaseInvoice, {
      fields: ['name', 'baseGrandTotal', 'exchangeRate'],
      filters: { name: ['in', bills.slice(i, i + 500)] } as never,
    })) as Record<string, unknown>[])
      out.set(str(r.name), {
        total: abs(units(r.baseGrandTotal)),
        rate: Number(r.exchangeRate) || 1,
      });
  return out;
}

function basisOf(f: Finding, paid: Set<string>): Basis {
  return {
    ...(f.strength ? { strength: f.strength } : {}),
    ...(f.rule === PRICE_CREEP ? { item: str(f.facts.item) } : {}),
    docs: f.subject.map((s) => ({
      name: s.name,
      state: s.state,
      ...(paid.has(s.name) ? { paid: true as const } : {}),
    })),
  };
}

/** Every open finding of the lines asked for, in turns of the queue. */
export async function readFindings(fyo: Fyo, what: Tell): Promise<Told[]> {
  const today = companyTodaySync(fyo);
  const year = addDays(today, -364);
  const found: Finding[] = [];
  const d = await serialized(() => duplicatesForPeriod(fyo, '', today));
  found.push(...d.bills.findings, ...d.payments.findings);
  if (what === 'all') {
    const j = await serialized(() => journalForPeriod(fyo, year, today));
    const p = await serialized(() => pricesForPeriod(fyo, year, today));
    found.push(...j.findings, ...p.findings);
  }
  return await serialized(async () =>
    inOrder(
      fyo,
      withAnswers(found, await answersByFingerprint(fyo)).filter(
        (f) => f.status === 'open'
      )
    )
  );
}

async function inOrder(fyo: Fyo, open: Finding[]): Promise<Told[]> {
  const bills = open.filter((f) => f.rule === DUPLICATE_BILL);
  const twice = bills
    .map((f) => f.subject.filter((s) => s.state === 'posted'))
    .filter((posted) => posted.length > 1);
  const paid = await paidOf(fyo, [...new Set(twice.flat().map((s) => s.name))]);
  const money = await moneyOf(fyo, [
    ...new Set(
      open
        .filter((f) => f.rule === DUPLICATE_BILL || f.rule === PRICE_CREEP)
        .flatMap((f) => f.subject.map((s) => s.name))
    ),
  ]);
  const stakeOf = (f: Finding): Units => {
    if (f.rule === DUPLICATE_BILL)
      return f.subject
        .filter(isLive)
        .map((s) => money.get(s.name)?.total ?? ZERO)
        .reduce((a, b) => (b < a ? b : a));
    if (f.rule === PRICE_CREEP) {
      const reasons = (f.facts.reasons as { impact: string }[]) ?? [];
      const rate = money.get(f.subject[0].name)?.rate ?? 1;
      const most = reasons
        .map((r) => abs(units(r.impact)))
        .reduce((a, b) => (b > a ? b : a), ZERO);
      return units((Number(formatUnits(most)) * rate).toFixed(2));
    }
    return abs(units(f.facts.totalDebit ?? f.subject[0].amount));
  };
  const oldest = (f: Finding) =>
    f.subject.map((s) => s.date).reduce((a, b) => (b < a ? b : a));
  return open
    .map((f) => ({
      finding: f,
      line: lineOf(f, paid),
      stake: stakeOf(f),
      thing: {
        key: f.fingerprint,
        rule: f.rule,
        documents: basisOf(f, paid),
      },
    }))
    .sort(
      (a, b) =>
        a.line - b.line ||
        (a.stake === b.stake ? 0 : a.stake > b.stake ? -1 : 1) ||
        oldest(a.finding).localeCompare(oldest(b.finding)) ||
        a.thing.key.localeCompare(b.thing.key)
    );
}

const basisIn = (n: Notice): Basis | null => {
  const b = n.documents as Basis | null;
  return b && Array.isArray(b.docs) ? b : null;
};

/**
 * Told, and now it can cost more: "may be" is "is the same bill", the copy is
 * no draft any more, or both are paid.
 */
const isWorse = (now: Basis, then: Basis): boolean => {
  const { sameNumber, posted, paid } = worseIn(now, then);
  return [sameNumber, posted, paid].some((names) => names.length > 0);
};

/** What of it is worse; for the message, by name. */
export interface Worse {
  /** Only alike then. Exact is by the bill's number (duplicates.ts, KeyKind). */
  sameNumber: string[];
  /** Drafts then, posted now. */
  posted: string[];
  /** All with money on them, now that they are more than one. */
  paid: string[];
}

/** What went out on bills that may be one, and how much of it too much. */
export interface PaidTogether {
  sum: string;
  /** Above the one bill's amount; '0' when it is no more than that. */
  tooMuch: string;
  currency: string;
}
function worseIn(now: Basis, then: Basis): Worse {
  const posted = now.docs.filter((d) => d.state === 'posted');
  const paid = (b: Basis) => b.docs.filter((d) => d.paid);
  const names = (docs: Basis['docs']) => docs.map((d) => d.name);
  return {
    sameNumber:
      now.strength === 'exact' && then.strength === 'likely'
        ? names(now.docs.filter(isLive))
        : [],
    posted:
      posted.length > 1
        ? names(
            posted.filter((d) =>
              then.docs.some((o) => o.name === d.name && o.state === 'draft')
            )
          )
        : [],
    paid: paid(now).length > 1 && paid(then).length < 2 ? names(paid(now)) : [],
  };
}

/**
 * New to the owner. A row by the fingerprint decides; `given` was never
 * confirmed. The fingerprint alone isn't enough: a price rise's changes when an
 * older bill is entered late. So one told row of the same rule that names all
 * its documents decides too, but only as they were posted then: a draft can get
 * another supplier or amount, and match again for another reason.
 */
export function isNew(told: Told, notices: Map<string, Notice>): boolean {
  if (notices.get(told.thing.key)?.state === 'given') return true;
  const now = told.thing.documents as Basis;
  return knownOf(told, notices).every((n) => {
    const then = basisIn(n);
    return !!then && isWorse(now, then);
  });
}

/**
 * New, but an agent spoke of it before: it got worse, or nobody confirmed the
 * report. The owner's last word on it is wrong or missing, so it isn't set
 * aside (finance-architect, issue 308).
 */
export const wasTold = (told: Told, notices: Map<string, Notice>): boolean =>
  notices.get(told.thing.key)?.state === 'given' ||
  knownOf(told, notices).some((n) => n.state === 'told');

const isNamed = (n: Notice) => n.place === 'first' || n.place === 'named';
/**
 * Why the owner hears of it again: what is worse than when they were told of
 * it last by name, and when that was. Null: no such report is confirmed.
 */
export function worseSince(
  told: Told,
  notices: Map<string, Notice>
): (Worse & { givenAt: string }) | null {
  const last = knownOf(told, notices)
    .filter((n) => n.state === 'told' && n.givenAt && isNamed(n))
    .reduce<Notice | null>(
      (a, b) => (a && a.givenAt! >= b.givenAt! ? a : b),
      null
    );
  const then = last && basisIn(last);
  if (!then) return null;
  const now = told.thing.documents as Basis;
  return isWorse(now, then)
    ? { ...worseIn(now, then), givenAt: last.givenAt! }
    : null;
}

/** Given out before, and nobody confirmed it: by its key, or its documents. */
export const wasGiven = (told: Told, notices: Map<string, Notice>): boolean => {
  const { docs } = told.thing.documents as Basis;
  return [...notices.values()].some(
    (n) =>
      n.state === 'given' &&
      n.rule === told.thing.rule &&
      (n.key === told.thing.key ||
        !!basisIn(n)?.docs.some((o) => docs.some((d) => d.name === o.name)))
  );
};

function knownOf(told: Told, notices: Map<string, Notice>): Notice[] {
  const now = told.thing.documents as Basis;
  return [...notices.values()].filter((n) => {
    if (n.state === 'given' || n.rule !== told.thing.rule) return false;
    if (n.key === told.thing.key) return true;
    const then = basisIn(n);
    return (
      !!then &&
      now.docs.length > 0 &&
      then.item === now.item &&
      now.docs.every((d) =>
        then.docs.some((o) => o.name === d.name && o.state !== 'draft')
      )
    );
  });
}

/**
 * Asked again in the turn that writes, for what is told by name (`whole`): is
 * it still open? For the others: do their documents still stand as they were?
 */
export async function stillOpen(
  fyo: Fyo,
  told: Told[],
  whole: (t: Told) => boolean
): Promise<Told[]> {
  const answers = await answersByFingerprint(fyo);
  const today = companyTodaySync(fyo);
  const states = new Map<string, string>();
  for (const schemaName of new Set(
    told.flatMap((t) => t.finding.subject.map((s) => s.schemaName))
  )) {
    const names = [
      ...new Set(
        told.flatMap((t) =>
          t.finding.subject
            .filter((s) => s.schemaName === schemaName)
            .map((s) => s.name)
        )
      ),
    ];
    for (let i = 0; i < names.length; i += 500)
      for (const r of (await fyo.db.getAllRaw(schemaName, {
        fields: ['name', 'submitted', 'cancelled'],
        filters: { name: ['in', names.slice(i, i + 500)] } as never,
      })) as Record<string, unknown>[])
        states.set(
          `${schemaName}\u0000${str(r.name)}`,
          Number(r.cancelled)
            ? 'cancelled'
            : Number(r.submitted)
            ? 'posted'
            : 'draft'
        );
  }
  const out: Told[] = [];
  for (const t of told) {
    const f = t.finding;
    if (withAnswers([f], answers)[0].status !== 'open') continue;
    const same = f.subject.every(
      (s) =>
        states.get(`${s.schemaName}\u0000${s.name}`) ===
        (s.state === 'returned' ? 'posted' : s.state)
    );
    if (!same) continue;
    if (whole(t) && [DUPLICATE_BILL, DUPLICATE_PAYMENT].includes(f.rule)) {
      const first = f.subject.find(isLive)!;
      const open = await openDuplicatesFor(
        fyo,
        first.schemaName,
        first.name,
        today
      );
      if (!open.some((o) => o.fingerprint === f.fingerprint)) continue;
    }
    out.push(t);
  }
  return out;
}
