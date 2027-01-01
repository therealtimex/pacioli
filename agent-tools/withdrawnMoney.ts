/**
 * Issue 268: what stands of the money of each withdrawn payment, and whether
 * the books have it. Month end, the page and the next approver all go by this.
 *
 * Money that was sent is in the books when a payment posted for it is named, or
 * when one with the same amount, payee and accounts is entered after the
 * withdrawal and posted **for the day it left**. One of another day can be next
 * month's rent, and one from before can have been sent by itself: that is
 * asked, never taken for it. Each posted payment stands for one.
 */
import type { Fyo } from 'fyo';
import { keptInRequest } from 'models/requestReads';
import { approvalContent, documentContentOf, getApproval } from './approvals';
import type { BatchItem } from './batches';
import { getBatchItems } from './batches';
import { formatUnits, parseUnits } from './decimal';
import { bankAccounts, moneyMoved } from './ruleMoney';
import type { MoneyNow } from './withdrawalAnswers';
import { isStillAsked, moneyNow, takesMoneyOut } from './withdrawalAnswers';
import type { Withdrawal, WithdrawnDocument } from './withdrawals';
import { withdrawalsIn } from './withdrawals';

interface Named {
  schemaName: string;
  name: string;
}
export type Row = Record<string, unknown>;
export type Dated = Named & { date: string };
export interface One {
  w: Withdrawal;
  d: WithdrawnDocument;
  /** Null: its approval isn't in the file any more. */
  stored: Pick<BatchItem, 'contentHash' | 'snapshot' | 'posting'> | null;
  /** The document's date as it was approved. */
  date: string;
}

export const keyOf = (w: Withdrawal, d: Named) =>
  JSON.stringify([w.action, d.schemaName, d.name]);
const named = ({ schemaName, name }: Named): Named => ({ schemaName, name });
const dated = (d: Dated): Dated => ({ ...named(d), date: d.date });
const nameOf = (d: Named) => JSON.stringify([d.schemaName, d.name]);
export const text = (v: unknown): string | null =>
  v === undefined || v === null || v === '' ? null : String(v);
export const dayOf = (v: unknown): string =>
  v instanceof Date
    ? v.toISOString().slice(0, 10)
    : String(v ?? '').slice(0, 10);
export const timeOf = (v: unknown): number => new Date(v as string).getTime();

export async function rowOf(
  fyo: Fyo,
  { schemaName, name }: Named
): Promise<Row | undefined> {
  const has = (f: string) =>
    !!fyo.schemaMap[schemaName]?.fields.some((x) => x.fieldname === f);
  const fields = ['submitted', 'cancelled', 'status', 'date'].filter(has);
  return (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name', 'created', ...fields],
      filters: { name },
    })) as Row[]
  )[0];
}

/** What each document of a withdrawal was when it was approved. */
async function storedOf(fyo: Fyo, w: Withdrawal): Promise<One[]> {
  // From the note beside the file alone, its approval can be missing here.
  const items: (Named & NonNullable<One['stored']>)[] = !w.approval
    ? []
    : w.isBatch
    ? await getBatchItems(fyo, w.approval)
    : [await getApproval(fyo, w.approval)].flatMap((a) => a ?? []);
  const out: One[] = [];
  for (const d of w.documents) {
    const stored =
      items.find((x) => x.schemaName === d.schemaName && x.name === d.name) ??
      null;
    const content = stored && documentContentOf(stored.snapshot);
    const date = dayOf(content?.date ?? (await rowOf(fyo, d))?.date);
    if (date) out.push({ w, d, stored, date });
  }
  return out;
}

export const totalOf = (content: Row): string | null => {
  const said = content.grandTotal ?? content.amount;
  const total =
    said === undefined || said === null
      ? ((content.accounts ?? []) as Row[]).reduce(
          (sum, r) => sum + (parseUnits(String(r.debit ?? '0')) ?? 0n),
          0n
        )
      : parseUnits(String(said));
  return total === null ? null : formatUnits(total);
};
export const ACCOUNTS = ['account', 'paymentAccount'];

/** Amount, payee and accounts, as text; not the day. */
export const moneyOf = (content: Row): string =>
  JSON.stringify([
    ...[totalOf(content), text(content.party)],
    ...ACCOUNTS.map((f) => text(content[f])),
    ((content.accounts ?? []) as Row[])
      .map((r) =>
        JSON.stringify([
          r.account,
          ...[r.debit, r.credit].map((v) => totalOf({ amount: v ?? '0' })),
        ])
      )
      .sort(),
  ]);
const moneyKey = ({ stored }: One): string | null =>
  stored && moneyOf(documentContentOf(stored.snapshot) as Row);

type Approved = Named &
  Pick<NonNullable<One['stored']>, 'snapshot' | 'posting'>;
interface Other extends Dated {
  created: number;
  isPosted: boolean;
  isCancelled: boolean;
  /** As far as its row, or its line on the account, tells: the same amount. */
  asMuch: boolean;
}

/**
 * Others that may be the same payment: of the same party, or without one from
 * the same account. None is opened for it.
 */
async function othersLike(
  fyo: Fyo,
  { schemaName, name, snapshot, posting }: Approved,
  onlyAsMuch: boolean
): Promise<Other[]> {
  const content = documentContentOf(snapshot) as Row;
  const party = text(content.party);
  let filters: Record<string, unknown>;
  let sameLine: Set<string> | null = null;
  if (party) filters = { party };
  else if (schemaName === 'JournalEntry') {
    const banks = await bankAccounts(fyo);
    const pays = (posting ?? []).find(
      (r) => banks.has(r.account) && moneyMoved([r], banks).out !== 0n
    )?.account;
    if (!pays) return [];
    const credit = (r: Row) => parseUnits(String(r.credit ?? '0')) ?? 0n;
    const own = ((content.accounts ?? []) as Row[])
      .filter((r) => r.account === pays)
      .map(credit);
    const lines = (
      (await fyo.db.getAllRaw('JournalEntryAccount', {
        fields: ['parent', 'credit'],
        filters: { account: pays },
      })) as Row[]
    ).filter((r) => credit(r) > 0n);
    const parents = (its: Row[]) => new Set(its.map((r) => String(r.parent)));
    sameLine = parents(lines.filter((r) => own.includes(credit(r))));
    const names = [...(onlyAsMuch ? sameLine : parents(lines))];
    if (!names.length) return [];
    filters = { name: ['in', names] };
  } else return [];
  const total = totalOf(content);
  const found = (await fyo.db.getAllRaw(schemaName, {
    fields: [
      ...['name', 'created', 'date', 'submitted', 'cancelled'],
      ...(schemaName === 'Payment' ? ['amount'] : []),
    ],
    filters: filters as never,
  })) as Row[];
  return found
    .filter((r) => r.name !== name)
    .map((r) => ({
      ...{ schemaName, name: String(r.name), date: dayOf(r.date) },
      created: timeOf(r.created),
      isPosted: !!Number(r.submitted ?? 0) && !Number(r.cancelled ?? 0),
      isCancelled: !!Number(r.cancelled ?? 0),
      asMuch: sameLine ? sameLine.has(String(r.name)) : totalOf(r) === total,
    }))
    .filter((r) => r.asMuch || !onlyAsMuch)
    .sort((a, b) => a.created - b.created);
}

/**
 * What was entered since a withdrawal and may stand for its document. The
 * person says which.
 */
export async function sinceOf(
  fyo: Fyo,
  { w, d, stored }: One
): Promise<Dated[]> {
  if (!stored || !w.at) return [];
  const its = await othersLike(fyo, { ...stored, ...named(d) }, false);
  return its.filter((r) => r.created > timeOf(w.at)).map(dated);
}

/** Reads each document once, however many it could stand for. */
function moneyReader(fyo: Fyo) {
  const kept = new Map<string, Promise<Dated & { key: string }>>();
  const read = async (d: Named) => {
    const doc = await fyo.doc.getDoc(d.schemaName, d.name, {
      skipDocumentCache: true,
    });
    const content = approvalContent(doc, 'submit') as Row;
    const key = (await takesMoneyOut(fyo, d)) ? moneyOf(content) : '';
    return { ...named(d), date: dayOf(content.date), key };
  };
  return {
    /** With its day, if it is posted and is that money. */
    is: async (d: Named, key: string | null): Promise<Dated[]> => {
      if (!key) return [];
      const known = kept.get(nameOf(d)) ?? read(d);
      kept.set(nameOf(d), known);
      const now = await known;
      return now.key === key ? [dated(now)] : [];
    },
  };
}

/** With rent, each month has one like it: only so many are asked about. */
const NEAREST = 5;
/**
 * One from before the withdrawal can be it, as when it was entered twice, but
 * was perhaps sent by itself: it is asked about, never taken for it, and only
 * when it is this near, or each week's wages would be asked about.
 */
const NEAR_DAYS = 5;
const daysApart = (a: string, b: string) =>
  Math.abs(timeOf(a) - timeOf(b)) / 86_400_000;
const nearestTo = (day: string, its: Dated[]) =>
  [...its]
    .sort((a, b) => daysApart(a.date, day) - daysApart(b.date, day))
    .slice(0, NEAREST);

/**
 * Entered since for the same amount, payee and accounts, and not posted yet: or
 * the page has it entered twice. Not what was withdrawn itself: that is another
 * payment. Whether one of them is this one, the person says.
 */
export async function enteredSince(
  fyo: Fyo,
  { all }: WithdrawnMoney,
  x: One
): Promise<Named[]> {
  if (!x.stored || !x.w.at) return [];
  const out: Named[] = [];
  for (const r of await othersLike(fyo, { ...x.stored, ...named(x.d) }, true)) {
    if (r.isPosted || r.isCancelled || r.created <= timeOf(x.w.at)) continue;
    if (all.some((y) => nameOf(y.d) === nameOf(r))) continue;
    const doc = await fyo.doc.getDoc(r.schemaName, r.name, {
      skipDocumentCache: true,
    });
    if (moneyOf(approvalContent(doc, 'submit') as Row) === moneyKey(x))
      out.push(named(r));
  }
  return out.slice(0, NEAREST);
}

/** Before it is withdrawn: as much is in the books, for about the same day. */
export async function postedAsMuch(fyo: Fyo, d: Approved): Promise<Dated[]> {
  const content = documentContentOf(d.snapshot) as Row;
  const day = dayOf(content.date);
  const reader = moneyReader(fyo);
  const out: Dated[] = [];
  for (const r of await othersLike(fyo, d, true))
    if (r.isPosted && daysApart(r.date, day) <= NEAR_DAYS)
      out.push(...(await reader.is(r, moneyOf(content))));
  return nearestTo(day, out);
}

export interface WithdrawnMoney {
  /** Every withdrawn document, the newest withdrawal first. */
  all: One[];
  said: Map<One, MoneyNow | null>;
  /** Money that was sent: the posted payments that are it. */
  inBooks: Map<One, Named[]>;
  /** A person named those, but their day isn't the one it left. */
  wrongDay: Map<One, Dated[]>;
  /**
   * Sent, not in the books: as much is posted on another day, or was before the
   * withdrawal. The nearest ones; a person says whether one is it.
   */
  otherDay: Map<One, Dated[]>;
}

export const withdrawnMoney = (fyo: Fyo): Promise<WithdrawnMoney> =>
  keptInRequest(fyo, 'withdrawnMoney', async () => {
    const all: One[] = [];
    for (const w of await withdrawalsIn(fyo))
      all.push(...(await storedOf(fyo, w)));
    const said: WithdrawnMoney['said'] = new Map();
    for (const x of all) said.set(x, await moneyNow(fyo, x.w, x.d));
    const inBooks: WithdrawnMoney['inBooks'] = new Map();
    const wrongDay: WithdrawnMoney['wrongDay'] = new Map();
    const otherDay: WithdrawnMoney['otherDay'] = new Map();
    const books = { all, said, inBooks, wrongDay, otherDay };
    const sent = all.filter((x) => said.get(x)?.money === 'sent');
    if (!sent.length) return books;

    const reader = moneyReader(fyo);
    const onOf = (x: One) => said.get(x)?.answer?.on ?? '';
    // Named for one, whatever was said of that: never another's as well.
    const used = new Set(
      [...said.values()].flatMap((s) => (s?.answer?.payments ?? []).map(nameOf))
    );
    for (const x of sent) {
      const its = said.get(x)?.answer?.payments ?? [];
      const stand: Dated[] = [];
      for (const p of its) stand.push(...(await reader.is(p, moneyKey(x))));
      if (!its.length || stand.length < its.length) continue;
      inBooks.set(x, its);
      if (stand.some((p) => p.date !== onOf(x))) wrongDay.set(x, stand);
    }
    /** The first one of that day that stands for none yet. */
    const settle = (x: One, its: Dated[]) => {
      const hit = its.find((p) => p.date === onOf(x) && !used.has(nameOf(p)));
      if (!hit) return;
      used.add(nameOf(hit));
      inBooks.set(x, [named(hit)]);
    };
    const open = () => sent.filter((x) => !inBooks.has(x));
    // Every document for itself first, then what was entered for another.
    const maybe = new Map<One, Dated[]>();
    for (const x of open()) {
      const own = (await rowOf(fyo, x.d))
        ? await reader.is(x.d, moneyKey(x))
        : [];
      maybe.set(x, own);
      settle(x, own);
    }
    for (const x of open()) {
      if (!x.stored) continue;
      const since: Dated[] = [];
      const before: Dated[] = [];
      for (const r of await othersLike(
        fyo,
        { ...x.stored, ...named(x.d) },
        true
      )) {
        const isSince = !!x.w.at && r.created > timeOf(x.w.at);
        if (!r.isPosted) continue;
        if (!isSince && daysApart(r.date, onOf(x)) > NEAR_DAYS) continue;
        (isSince ? since : before).push(...(await reader.is(r, moneyKey(x))));
      }
      maybe.set(x, [...(maybe.get(x) ?? []), ...since, ...before]);
      settle(x, since);
    }
    for (const x of open()) {
      const rest = (maybe.get(x) ?? []).filter((p) => !used.has(nameOf(p)));
      if (rest.length) otherDay.set(x, nearestTo(onOf(x), rest));
    }
    return books;
  });

/**
 * "I don't know" is answered too by a later withdrawal of the same document,
 * for the same amount, payee and accounts, of which it was said: not sent.
 */
export function saidNotSentSince({ all, said }: WithdrawnMoney, x: One) {
  const key = moneyKey(x);
  return (
    key !== null &&
    all
      .slice(0, all.indexOf(x))
      .some(
        (y) =>
          keyOf(y.w, y.d) === keyOf(x.w, x.d) &&
          said.get(y)?.money === 'notSent' &&
          moneyKey(y) === key
      )
  );
}

/** Whether somebody still has to do something about its money. */
export async function isOpenNow(
  fyo: Fyo,
  now: WithdrawnMoney,
  x: One
): Promise<boolean> {
  const money = now.said.get(x) ?? null;
  if (money?.money === 'sent') return !now.inBooks.has(x);
  return (
    (await isStillAsked(fyo, money, x.d)) &&
    !(money?.money === 'unknown' && saidNotSentSince(now, x))
  );
}

/** Its place in the list; `w` can have been read by itself. */
export const oneOf = (now: WithdrawnMoney, w: Withdrawal, of: Named) =>
  now.all.find(
    (y) =>
      y.w.id === w.id &&
      y.w.approval === w.approval &&
      nameOf(y.d) === nameOf(of)
  );

export async function isMoneyOpen(
  fyo: Fyo,
  w: Withdrawal,
  of: Named
): Promise<boolean> {
  const now = await withdrawnMoney(fyo);
  const x = oneOf(now, w, of);
  return !!x && (await isOpenNow(fyo, now, x));
}

export interface SaidOfMoney {
  said: 'unknown' | 'sentOther' | 'sent';
  /** Of `sent`: the day it left. */
  on?: string;
  /** Of `sent`: the posted payments that are it. */
  inBooks?: string[];
  /** Of `sent`, not in the books: posted ones that may be it. */
  otherDay?: Dated[];
  /** Of `sent`: this request is for something else than what was sent. */
  changed?: true;
  /** Of `sent`: the date of this request, when it isn't that day. */
  dated?: string;
}

/** What the next approver has to know of it, or it is sent twice. */
export async function moneySaid(
  fyo: Fyo,
  w: Withdrawal,
  of: Named,
  /** What is asked for now. */
  snapshot?: Record<string, unknown> | null
): Promise<SaidOfMoney | undefined> {
  const now = await withdrawnMoney(fyo);
  const x = oneOf(now, w, of);
  // Without a date it isn't in the list; what was said of it still counts.
  const s = x ? now.said.get(x) : await moneyNow(fyo, w, of);
  if (!s || s.money === 'notSent') return undefined;
  if (s.money === 'unknown' && x && saidNotSentSince(now, x)) return undefined;
  if (s.money !== 'sent') return { said: s.money };
  const inBooks = x && now.inBooks.get(x);
  const otherDay = x && now.otherDay.get(x);
  const asked = snapshot && (documentContentOf(snapshot) as Row);
  const on = s.answer?.on;
  const date = asked ? dayOf(asked.date) : '';
  return {
    said: s.money,
    ...(on ? { on } : {}),
    ...(inBooks ? { inBooks: inBooks.map((p) => p.name) } : {}),
    ...(otherDay ? { otherDay } : {}),
    ...(asked && x && moneyKey(x) !== moneyOf(asked)
      ? { changed: true as const }
      : {}),
    ...(on && date && date !== on ? { dated: date } : {}),
  };
}
