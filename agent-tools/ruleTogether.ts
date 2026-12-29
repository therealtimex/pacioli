/**
 * Issue 359, part 3: `together`. A rule above an amount also applies to a
 * document that stays below it, when the document comes above it with others
 * of the rule's kinds: the same party's, asked for before it, dated or asked
 * for within the rule's days.
 *
 * - **In order of request.** A document is judged with those before it, never
 *   with a later one. So nothing approved lapses because of what comes after,
 *   and of two that cross the limit one always is the later. Two of the same
 *   moment stand by their ids, a batch's by their position.
 * - **What counts:** posted, approved and waiting. Not what was rejected,
 *   replaced, discarded, cancelled or deleted, except money that went out:
 *   a payment made, or an entry that paid from a bank or cash account, that
 *   posted by a request and was cancelled since still counts (issue 392), so
 *   that paying, cancelling and paying again doesn't split a sum. A document
 *   counts once, with the most it was asked for.
 *   An approval that a person withdrew goes on counting where it was, also
 *   once its draft is discarded or the new request rejected (issue 268), so
 *   that withdrawing one doesn't let another through that it held back.
 * - **By document date or by request time**, either one: the agent writes the
 *   date, so the date alone can't take a document out.
 * - **Whose:** the party's. A document without one goes by each bank or cash
 *   account in it, a stock movement by each item, always with its whole
 *   amount. An entry that touches no bank or cash account isn't added up.
 * - **The till's walk-in customer** is many people. What a till sold to its own
 *   (the sale, its return, shipment and receipt) isn't added up. All else on
 *   that party is: what no till made, and money paid to it. Which it is, is
 *   kept with the request, so naming another customer later changes nothing.
 * - More than `MAX_TOGETHER_DOCUMENTS` count as above every limit.
 * - **In another currency** (issue 378): each counts by the judged document's
 *   books' rate for the rule, as if it were judged now (ruleForeign.ts); what
 *   was kept with its request is at its own rate. An entry that took more
 *   from a foreign account than that held counts as above every limit.
 *
 * What a request counts, and for whom, is kept beside it (`counted…`), so that
 * no snapshot is read for this. Those columns aren't signed: somebody who
 * writes into the file can make `together` count less, but not change what a
 * document counts by itself.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import {
  calendarDateString,
  orderCompanyTotal,
} from 'models/posting/postingContent';
import { ModelNameEnum } from 'models/types';
import type { ApprovalRule, RuleKind } from './approvalRuleShape';
import type { ApprovalAction } from './approvals';
import { documentContentOf, POSTABLE_SCHEMAS } from './approvals';
import type { Units } from './decimal';
import { formatUnits, parseUnits } from './decimal';
import type { PostingLine } from './postingPreview';
import type { Asked, Judged } from './ruleCounted';
import {
  countedOf,
  countedUnder,
  covers,
  debitsOf,
  INVOICES,
  largestCounted,
  MONEY_MOVERS,
  movesMoney,
  positive,
  RETURN,
  typeOf,
  wayOf,
} from './ruleCounted';
import type { Moved, TillOwn } from './ruleMoney';
import {
  bankAccounts,
  moneyMoved,
  movesFor,
  paymentWay,
  tillOwnOf,
  tookMoreThanHeld,
} from './ruleMoney';
import type { BooksRates, Rates } from './ruleForeign';
import {
  countedAtBooks,
  foreignMoves,
  foreignOnly,
  hasCurrency,
  movedAtBooks,
} from './ruleForeign';
import type { Counted, Together } from './viewTypes';
import { withdrawalsIn } from './withdrawals';
import { keptInRequest } from 'models/requestReads';
import type { QueryFilter } from 'utils/db/types';

export const MAX_TOGETHER_DOCUMENTS = 10_000;
/** Above this many parties, the whole window is read once instead. */
const KEYS_ONE_BY_ONE = 5;
const AT_ONCE = 400;
const DOCUMENTS_SHOWN = 10;
const DAY = 86_400_000;

const TABLES = ['AgentApproval', 'AgentApprovalBatchItem'] as const;
type Table = typeof TABLES[number];
type Raw = Record<string, unknown>;

/* ------------------------------------------------------------------ */
/* What is kept beside a request                                       */
/* ------------------------------------------------------------------ */

/** Beside a request; null in one made while the company had no rules. */
export interface CountedColumns {
  /** JSON: `party:…` or `till:…`, or each `account:…` or `item:…`. */
  countedFor: string;
  countedAmount: string | null;
  countedDate: string;
  countedAs: string;
}

/** Instead of a date: null says that nothing was counted yet. */
const NO_DATE = '-';

const unique = (all: unknown[]) => [
  ...new Set(all.filter((v): v is string => typeof v === 'string' && v !== '')),
];

/** What a till sold to its walk-in customer: added up with nothing. */
const TILL = 'till:';

function keysOf(d: Judged, banks: Set<string>, tillSold: boolean): string[] {
  const content = documentContentOf(d.content);
  const { party } = content;
  if (party) return [`${tillSold ? TILL : 'party:'}${String(party)}`];
  const rows = (v: unknown) =>
    (Array.isArray(v) ? (v as unknown[]) : []).filter(isObject);
  if (d.schemaName === ModelNameEnum.StockMovement)
    return unique(rows(content.items).map((r) => r.item)).map(
      (item) => `item:${item}`
    );
  return [
    // Issue 375: an entry adds up with each party on its rows too.
    ...unique(rows(content.accounts).map((r) => r.party)).map(
      (p) => `party:${p}`
    ),
    ...unique([
      content.account,
      content.paymentAccount,
      ...rows(content.accounts).map((r) => r.account),
    ])
      .filter((account) => banks.has(account))
      .map((account) => `account:${account}`),
  ];
}

/**
 * Which of these a till sold to its own walk-in customer. Only the till's own
 * writes set `tillSession` (agent-tools/till/tillWall.ts); being on a till's
 * customer isn't enough, since an agent may name one.
 */
async function soldAtTill(
  fyo: Fyo,
  documents: (Pick<Other, 'schemaName' | 'name' | 'action' | 'paymentType'> & {
    party: unknown;
  })[]
): Promise<Set<string>> {
  const sold = new Set<string>();
  const may = documents.filter((d) => d.party && comesIn(d));
  const at: { doc: string; party: unknown; session: string }[] = [];
  for (const schemaName of unique(may.map((d) => d.schemaName))) {
    const parties = new Map(
      may
        .filter((d) => d.schemaName === schemaName)
        .map((d) => [d.name, d.party])
    );
    for (const r of await rowsOf(
      fyo,
      schemaName,
      'name',
      [...parties.keys()],
      ['name', 'tillSession']
    ))
      if (r.tillSession)
        at.push({
          doc: docKey({ schemaName, name: String(r.name) }),
          party: parties.get(String(r.name)),
          session: String(r.tillSession),
        });
  }
  if (!at.length) return sold;
  const tills = new Map(
    (
      await rowsOf(
        fyo,
        ModelNameEnum.TillSession,
        'name',
        unique(at.map((a) => a.session)),
        ['name', 'till']
      )
    ).map((s) => [s.name, s.till])
  );
  const walkIn = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.POSProfile, {
        fields: ['name', 'posCustomer'],
      })) as Raw[]
    ).map((p) => [p.name, p.posCustomer])
  );
  for (const { doc, party, session } of at)
    if (walkIn.get(tills.get(session)) === party) sold.add(doc);
  return sold;
}

const forTill = (d: Judged) => {
  const { party, paymentType } = documentContentOf(d.content);
  return { ...d, party, paymentType: typeOf(paymentType) };
};

/** Whose each document is: as kept with its request, if it has one. */
async function keysFor(
  fyo: Fyo,
  documents: Judged[],
  banks: Set<string>
): Promise<Map<Judged, string[]>> {
  const kept = new Map<string, unknown>();
  const asked = documents.filter((d) => d.asked && comesIn(forTill(d)));
  for (const table of asked.length ? TABLES : [])
    for (const r of await rowsOf(
      fyo,
      table,
      'name',
      asked.map((d) => d.asked!.id),
      ['name', 'countedFor']
    ))
      if (r.countedFor) kept.set(String(r.name), read(r.countedFor));
  const had = (d: Judged) => d.asked && kept.get(d.asked.id);
  const sold = await soldAtTill(
    fyo,
    documents.filter((d) => !had(d)).map(forTill)
  );
  return new Map(
    documents.map((d) => {
      const of = had(d);
      const tillSold = of
        ? Array.isArray(of) && of.some((k) => String(k).startsWith(TILL))
        : sold.has(docKey(d));
      return [d, keysOf(d, banks, tillSold)];
    })
  );
}

/** What to keep beside the requests for these documents. */
export async function countedColumns(
  fyo: Fyo,
  documents: Judged[]
): Promise<CountedColumns[]> {
  const keys = await keysFor(fyo, documents, await bankAccounts(fyo));
  const out: CountedColumns[] = [];
  for (const d of documents) {
    const content = documentContentOf(d.content);
    const { date } = content;
    out.push({
      countedFor: JSON.stringify(keys.get(d)),
      countedAmount: (await countedOf(fyo, d)).amount,
      countedDate: String(date ?? NO_DATE),
      // Issue 375: a note's `return` too, so a note's kind finds it later.
      countedAs: wayOf(content),
    });
  }
  return out;
}

/**
 * Requests without what they count: made before the company had rules, or by
 * a Pacioli from before issue 359. Worked out from what they say. One that
 * can't be read never stops the others, nor the owner who saves the rules: its
 * amount is empty, which counts as above every limit.
 */
async function notCounted(
  fyo: Fyo,
  table: Table
): Promise<{ name: string; columns: CountedColumns }[]> {
  const rows = (await fyo.db.getAllRaw(table, {
    fields: ['name'],
    filters: { countedDate: null },
  })) as { name: string }[];
  const out: { name: string; columns: CountedColumns }[] = [];
  for (const some of inParts(rows.map((r) => r.name))) {
    const full = (await fyo.db.getAllRaw(table, {
      fields: [
        'name',
        'referenceType',
        'referenceName',
        ...(table === 'AgentApproval' ? ['action'] : []),
        'snapshot',
        'posting',
      ],
      filters: { name: ['in', some] },
    })) as Raw[];
    const columns = await countedColumns(
      fyo,
      full.map((r) => ({
        schemaName: String(r.referenceType),
        name: String(r.referenceName),
        action: (r.action ?? 'submit') as ApprovalAction,
        content: contentIn(r.snapshot),
        // One from before postings were kept: it can't be counted.
        posting: () =>
          linesIn(r.posting) ?? ([{ debit: '?' }] as PostingLine[]),
        asked: null,
      }))
    );
    full.forEach((r, i) =>
      out.push({ name: String(r.name), columns: columns[i] })
    );
  }
  return out;
}

function read(json: unknown): Raw | null {
  try {
    return JSON.parse(String(json ?? 'null')) as Raw | null;
  } catch {
    return null;
  }
}

const isObject = (v: unknown): v is Raw =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const contentIn = (json: unknown): Raw => {
  const v = read(json);
  return isObject(v) && isObject(documentContentOf(v)) ? v : {};
};
const linesIn = (json: unknown): PostingLine[] | null => {
  const v = read(json) as unknown;
  return Array.isArray(v) && v.every(isObject)
    ? (v as unknown as PostingLine[])
    : null;
};

function* inParts<T>(all: T[]): Generator<T[]> {
  for (let i = 0; i < all.length; i += AT_ONCE) yield all.slice(i, i + AT_ONCE);
}

/**
 * Issue 375, once: requests for journal entries and invoices made since
 * `since` are counted again, so that an entry adds up by the parties on its
 * rows too, and a note is known as one (`countedAs`). Waiting, approved and
 * posted ones alike; the columns aren't signed, and this can run twice
 * without harm.
 */
export async function recountEntries(fyo: Fyo, since: string): Promise<number> {
  let n = 0;
  for (const table of TABLES) {
    // Only what counts otherwise now: entries, and invoices that are notes
    // (their content says isReturn); an invoice's count is as it was.
    const of = async (filters: Record<string, unknown>) =>
      (
        (await fyo.db.getAllRaw(table, {
          fields: ['name'],
          filters: { ...filters, created: ['>=', since] },
        })) as { name: string }[]
      ).map((r) => r.name);
    const names = [
      ...(await of({ referenceType: ModelNameEnum.JournalEntry })),
      ...(await of({
        referenceType: ['in', [...INVOICES]],
        snapshot: ['like', '%"isReturn":true%'],
      })),
    ];
    for (const some of inParts(names)) {
      const full = (await fyo.db.getAllRaw(table, {
        fields: [
          'name',
          'referenceType',
          'referenceName',
          ...(table === 'AgentApproval' ? ['action'] : []),
          'snapshot',
          'posting',
        ],
        filters: { name: ['in', some] },
      })) as Raw[];
      const columns = await countedColumns(
        fyo,
        full.map((r) => ({
          schemaName: String(r.referenceType),
          name: String(r.referenceName),
          action: (r.action ?? 'submit') as ApprovalAction,
          content: contentIn(r.snapshot),
          posting: () =>
            linesIn(r.posting) ?? ([{ debit: '?' }] as PostingLine[]),
          asked: null,
        }))
      );
      for (const [i, r] of full.entries()) {
        await fyo.db.update(table, {
          name: String(r.name),
          countedFor: columns[i].countedFor,
          countedAs: columns[i].countedAs,
        });
        n++;
      }
    }
  }
  return n;
}

/** With the rules' first version, and any later one: what is still missing. */
export async function countRequests(fyo: Fyo): Promise<void> {
  for (const table of TABLES)
    for (const { name, columns } of await notCounted(fyo, table))
      await fyo.db.update(table, { name, ...columns });
}

/* ------------------------------------------------------------------ */
/* The documents before one                                            */
/* ------------------------------------------------------------------ */

/** A document that may count, with one of its requests or as posted. */
interface Other {
  schemaName: string;
  name: string;
  action: ApprovalAction;
  paymentType: string;
  /** Null: it can't be read. */
  amount: Units | null;
  /** Issue 375: what it moves on bank and cash accounts; null: not asked. */
  moved: Moved | null;
  /** Issue 378: its content, if any of it is in another currency. */
  foreign: Raw | null;
  date: string | null;
  asked: Asked;
  /** Posted without a request: `asked` is when its draft was made. */
  byDateOnly: boolean;
  /** `cancelled`: posted, cancelled since, still counted (issue 392). */
  state: 'posted' | 'approved' | 'pending' | 'cancelled' | 'withdrawn';
}

/** Money out, whichever way: what goes on counting once cancelled. */
const PAYS: RuleKind = {
  schemaName: ModelNameEnum.Payment,
  action: 'submit',
  paymentType: 'pay',
};

/** One of the others, with its day, its time and which document it is. */
interface Held {
  o: Other;
  doc: string;
  day: number;
  time: number;
}

/** What is judged: a document, with the rules it may meet with others. */
export interface Adding {
  d: Judged;
  counted: Counted;
  /** Of those that cover it and that it doesn't exceed by itself. */
  rules: ApprovalRule[];
}

/** After everything asked for already. */
const NOW = '~';
const docKey = (d: { schemaName: string; name: string }) =>
  JSON.stringify([d.schemaName, d.name]);
const before = (a: Asked, b: Asked) =>
  a.at < b.at || (a.at === b.at && a.id < b.id);
const iso = (v: unknown) => {
  const at = new Date(String(v));
  return Number.isNaN(at.getTime()) ? '' : at.toISOString();
};
const dayOf = (date: string | null) =>
  date === null ? NaN : Date.parse(`${date}T00:00:00Z`) / DAY;
const dateOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

/** What a till may make for a customer, but for the money it pays back. */
const comesIn = (d: Pick<Other, 'schemaName' | 'action' | 'paymentType'>) =>
  d.action === 'submit' &&
  (d.schemaName === ModelNameEnum.SalesInvoice ||
    d.schemaName === ModelNameEnum.Shipment ||
    (d.schemaName === ModelNameEnum.Payment && d.paymentType === 'receive'));

/**
 * For each document and rule, what brings it above the rule's amount together
 * with those before it; nothing where they stay within it.
 */
export async function addUp(
  fyo: Fyo,
  adding: Adding[],
  /**
   * All that are judged at once, in their order: those asked for now too,
   * with what they count by their own kind and what they move.
   */
  all: { d: Judged; counted: Counted | null; moved: Moved | null }[],
  rates: BooksRates
): Promise<Map<Judged, Map<string, Together>>> {
  const out = new Map<Judged, Map<string, Together>>();
  if (!adding.length) return out;
  const banks = await bankAccounts(fyo);
  const now = Date.now();
  const kept = await keptPlaces(fyo);
  const place = new Map(
    all.map(({ d }, i) => [
      d,
      (d.asked && kept.get(d.asked.id)) ??
        d.asked ?? { at: NOW, id: String(i).padStart(6, '0') },
    ])
  );
  const timeOf = (a: Asked) => (a.at === NOW ? now : Date.parse(a.at));
  const keysIn = await keysFor(
    fyo,
    all.map(({ d }) => d),
    banks
  );
  const keysAdded = (d: Judged) =>
    keysIn.get(d)!.filter((k) => !k.startsWith(TILL));

  const others = await othersOf(fyo, {
    keys: unique(adding.flatMap(({ d }) => keysAdded(d))),
    days: Math.max(...adding.flatMap((a) => a.rules.map((r) => r.together))),
    dates: adding.map(({ d }) => dayOf(dateIn(d))),
    since: Math.min(...adding.map(({ d }) => timeOf(place.get(d)!))),
    rules: [...new Set(adding.flatMap((a) => a.rules))],
  });
  // Those asked for in this very call stand where they will, once.
  const asking = all.filter(({ d }) => !d.asked);
  const askingNow = new Set(asking.map(({ d }) => docKey(d)));
  for (const [key, list] of others.of)
    others.of.set(
      key,
      list.filter((o) => !askingNow.has(docKey(o)))
    );
  for (const { d, counted, moved } of asking)
    for (const key of counted ? keysAdded(d) : [])
      others.of.get(key)?.push({
        schemaName: d.schemaName,
        name: d.name,
        action: d.action,
        paymentType: wayOf(documentContentOf(d.content)),
        amount: counted!.amount === null ? null : parseUnits(counted!.amount),
        moved,
        foreign: foreignOnly(fyo, d.schemaName, documentContentOf(d.content)),
        date: dateIn(d),
        asked: place.get(d)!,
        byDateOnly: false,
        state: 'pending',
      });

  /** A key's documents that a rule covers, with what each is held to. */
  const held = new Map<string, Held[]>();
  const heldOf = (rule: ApprovalRule, key: string) => {
    const at = JSON.stringify([rule.id, key]);
    const had = held.get(at);
    if (had) return had;
    const list = (others.of.get(key) ?? [])
      .filter((o) =>
        rule.kinds.some((k) => covers(k, o, o.paymentType, o.moved))
      )
      .map((o) => ({
        o,
        doc: docKey(o),
        day: dayOf(o.date),
        time: timeOf(o.asked),
      }));
    held.set(at, list);
    return list;
  };

  for (const { d, counted, rules } of adding) {
    const at = place.get(d)!;
    const day = dayOf(dateIn(d));
    const time = timeOf(at);
    const doc = docKey(d);
    for (const rule of rules)
      for (const key of keysAdded(d)) {
        const counts = (h: Held) =>
          before(h.o.asked, at) &&
          (Math.abs(h.day - day) <= rule.together ||
            (!h.o.byDateOnly && time - h.time <= rule.together * DAY)) &&
          h.doc !== doc;
        const inBooks = rates.for({ rule, date: dateIn(d) ?? '' });
        const found = new Map<string, Added>();
        for (const h of heldOf(rule, key)) {
          if (!counts(h)) continue;
          const had = found.get(h.doc);
          const one = await under(fyo, rule, h.o, inBooks);
          if (!had || larger(one.amount, had.amount)) found.set(h.doc, one);
        }
        const tooMany =
          others.tooMany.has(key) || found.size > MAX_TOGETHER_DOCUMENTS;
        let sum: Units | null = parseUnits(counted.amount);
        for (const { amount } of found.values())
          sum = sum === null || amount === null ? null : sum + amount;
        if (!tooMany && sum !== null && sum <= parseUnits(rule.above)!)
          continue;
        const together: Together = {
          days: rule.together,
          by: key.slice(0, key.indexOf(':')) as Together['by'],
          of: key.slice(key.indexOf(':') + 1),
          sum: sum === null || tooMany ? null : formatUnits(sum),
          count: found.size,
          documents: [...found.values()]
            .sort((a, b) => (before(a.o.asked, b.o.asked) ? 1 : -1))
            .slice(0, DOCUMENTS_SHOWN)
            .map(({ o, amount, why }) => ({
              schemaName: o.schemaName,
              name: o.name,
              action: o.action,
              amount: amount === null ? null : formatUnits(amount),
              state: o.state,
              ...(why ? { why } : {}),
            })),
          ...(tooMany ? { reason: 'TOGETHER_TOO_MANY' as const } : {}),
        };
        const mineSoFar = out.get(d) ?? new Map<string, Together>();
        out.set(d, mineSoFar.set(rule.id, together));
        break;
      }
  }
  return out;
}

const larger = (a: Units | null, b: Units | null) =>
  b !== null && (a === null || a > b);

/**
 * Issue 375: what a rule counts of another document: by its own kind, or by
 * the money it moves, the larger.
 */
async function under(
  fyo: Fyo,
  rule: ApprovalRule,
  o: Other,
  at: Rates
): Promise<Added> {
  let own: Counted = {
    what: 'debits',
    amount: o.amount === null ? null : formatUnits(o.amount),
  };
  let { moved } = o;
  if (o.foreign) {
    own = await countedAtBooks(fyo, { ...o, content: o.foreign }, own, at);
    moved = moved && (await movedAtBooks(fyo, moved, at));
  }
  const c = largestCounted(
    rule.kinds.flatMap(
      (k) => countedUnder(k, o, o.paymentType, own, moved) ?? []
    )
  );
  return {
    o,
    amount: c?.amount == null ? null : parseUnits(c.amount),
    why: c?.why,
  };
}

/** One of the others, with what a rule counts of it. */
interface Added {
  o: Other;
  amount: Units | null;
  why: Counted['why'];
}

/**
 * Issue 378: what was asked for in another currency, by its request. Read
 * from the kept content, not from the document: a draft may have changed
 * since, and change back.
 */
async function foreignContents(
  fyo: Fyo,
  found: { table: Table; row: Raw }[]
): Promise<Map<string, Raw>> {
  const out = new Map<string, Raw>();
  const own = companyCurrency(fyo);
  const has = (currency: string) => ({
    snapshot: ['like', `%"currency":"${currency}%`],
  });
  for (const table of TABLES) {
    const of = found.filter(
      ({ table: its, row }) =>
        its === table &&
        (row.referenceType === ModelNameEnum.JournalEntry ||
          hasCurrency(String(row.referenceType)))
    );
    // An invoice's and an order's content name their currency once, so those
    // in the company's needn't be read. An entry's name each foreign line's.
    const total = of.filter(
      ({ row }) => row.referenceType !== ModelNameEnum.JournalEntry
    );
    const inOwn = new Set(
      (
        await rowsOf(
          fyo,
          table,
          'name',
          total.map(({ row }) => String(row.name)),
          ['name'],
          has(`${own}"`)
        )
      ).map((r) => String(r.name))
    );
    const names = of
      .map(({ row }) => String(row.name))
      .filter((name) => !inOwn.has(name));
    const schemaOf = new Map(
      of.map(({ row }) => [String(row.name), String(row.referenceType)])
    );
    for (const r of await rowsOf(
      fyo,
      table,
      'name',
      names,
      ['name', 'snapshot'],
      has('')
    )) {
      const name = String(r.name);
      const content = foreignOnly(
        fyo,
        schemaOf.get(name)!,
        documentContentOf(contentIn(r.snapshot))
      );
      if (content) out.set(name, content);
    }
  }
  return out;
}

/** What an earlier entry moved, with its foreign lines, as `movedOf`. */
async function withForeign(
  fyo: Fyo,
  moved: Moved,
  name: string,
  content: Raw,
  posting: readonly { account: unknown; debit?: unknown; credit?: unknown }[],
  banks: ReadonlySet<string>,
  posted: boolean
): Promise<Moved> {
  const d = { schemaName: ModelNameEnum.JournalEntry as string, name };
  const foreign = foreignMoves(fyo, content, posting, banks);
  return {
    ...moved,
    ...(foreign ? { foreign } : {}),
    ...((await tookMoreThanHeld(fyo, d, content, banks, posted))
      ? { out: null, why: { out: { why: 'MORE_THAN_HELD' as const } } }
      : {}),
  };
}
const dateIn = (d: Judged) =>
  (documentContentOf(d.content).date as string | null | undefined) ?? null;

interface Range {
  keys: string[];
  /** The longest window of the rules. */
  days: number;
  /** The documents' own dates, as days. */
  dates: number[];
  /** When the first of them was asked for. */
  since: number;
  rules: ApprovalRule[];
}
interface Others {
  of: Map<string, Other[]>;
  tooMany: Set<string>;
}

/** Whatever may count for these keys, wider than any one document's window. */
async function othersOf(fyo: Fyo, range: Range): Promise<Others> {
  const { keys, rules } = range;
  const others: Others = {
    of: new Map(keys.map((k) => [k, []])),
    tooMany: new Set(),
  };
  if (!keys.length) return others;
  const dates = range.dates.filter((d) => !Number.isNaN(d));
  const dated = dates.length
    ? ([
        dateOf(Math.min(...dates) - range.days),
        dateOf(Math.max(...dates) + range.days),
      ] as const)
    : null;
  const since = new Date(range.since - range.days * DAY).toISOString();
  const covered = (
    o: Pick<Other, 'schemaName' | 'action' | 'paymentType'>,
    moved: Moved | null = null
  ) =>
    rules.some((r) => r.kinds.some((k) => covers(k, o, o.paymentType, moved)));
  // Issue 375: whether a payment kind may cover an entry by its money.
  const money = rules.some((r) => r.kinds.some((k) => paymentWay(k)));
  // Issue 392: a rule on entries reads, for a cancelled one, what went out.
  const entries = rules.some((r) =>
    r.kinds.some((k) => k.schemaName === ModelNameEnum.JournalEntry)
  );

  const found = new Map<string, { table: Table; row: Raw; keys: string[] }>();
  for (const table of TABLES) {
    const fields = [
      'name',
      'referenceType',
      'referenceName',
      ...(table === 'AgentApproval' ? ['action', 'status'] : ['batch']),
      'consumedAt',
      'created',
      ...['countedFor', 'countedAmount', 'countedDate', 'countedAs'],
      ...(money || entries ? ['posting'] : []),
    ];
    const take = (row: Raw) => {
      const of = (read(row.countedFor) as unknown as string[] | null) ?? [];
      const mine = of.filter((k) => others.of.has(k));
      const kind = {
        schemaName: String(row.referenceType),
        action: (row.action ?? 'submit') as ApprovalAction,
        paymentType: String(row.countedAs),
      };
      if (mine.length && (covered(kind) || (money && movesMoney(kind))))
        found.set(String(row.name), { table, row, keys: mine });
    };
    const oneByOne = keys.length <= KEYS_ONE_BY_ONE;
    // `countedFor` is a list, matched by LIKE with a leading `%`, which no
    // index can find. So the indexes start with the day or the time, and the
    // LIKE is checked inside them. One key per row would turn that round.
    const windows: QueryFilter[] = [{ created: ['>=', since] }];
    if (dated) windows.push({ countedDate: ['>=', dated[0], '<=', dated[1]] });
    for (const key of oneByOne ? keys : [null])
      for (const window of windows) {
        const rows = (await fyo.db.getAllRaw(table, {
          fields,
          filters: {
            ...window,
            ...(key === null
              ? {}
              : { countedFor: ['like', `%${JSON.stringify(key)}%`] }),
          },
          ...(key === null ? {} : { limit: MAX_TOGETHER_DOCUMENTS + 1 }),
        })) as Raw[];
        // Counted before `take` leaves out what only looks alike (LIKE takes
        // `_` for any letter): with rows cut off, nobody knows what is missing.
        if (key !== null && rows.length > MAX_TOGETHER_DOCUMENTS)
          others.tooMany.add(key);
        rows.forEach(take);
      }
    // Few or none: a Pacioli from before issue 359 made them since.
    const missing = await notCounted(fyo, table);
    for (const some of inParts(missing)) {
      const rows = (await fyo.db.getAllRaw(table, {
        fields,
        filters: { name: ['in', some.map((m) => m.name)] },
      })) as Raw[];
      for (const row of rows)
        take({ ...row, ...some.find((m) => m.name === row.name)!.columns });
    }
  }

  // Issue 375: what each moved, from the posting kept with its request; one
  // without a readable posting by what it counts, which is never too small.
  const movedOfRow = new Map<string, Moved>();
  const foreignOf = await foreignContents(fyo, [...found.values()]);
  if (money) {
    const banks = await bankAccounts(fyo);
    const movers = [...found.entries()].filter(([, { row }]) =>
      movesMoney({
        schemaName: String(row.referenceType),
        action: (row.action ?? 'submit') as ApprovalAction,
      })
    );
    const till = await tillOwnOf(
      fyo,
      movers
        .filter(
          ([, { row }]) => row.referenceType === ModelNameEnum.JournalEntry
        )
        .map(([, { row }]) => String(row.referenceName))
    );
    for (const [name, { row }] of movers) {
      const lines = linesIn(row.posting);
      const kept =
        row.countedAmount === null ? null : parseUnits(row.countedAmount);
      const reference = String(row.referenceName);
      const moved = lines
        ? moneyMoved(lines, banks, till.get(reference) ?? null)
        : { out: kept, in: kept };
      const content = foreignOf.get(name);
      movedOfRow.set(
        name,
        content && row.referenceType === ModelNameEnum.JournalEntry
          ? await withForeign(
              fyo,
              moved,
              reference,
              content,
              lines ?? [],
              banks,
              !!row.consumedAt
            )
          : moved
      );
      const kind = {
        schemaName: String(row.referenceType),
        action: (row.action ?? 'submit') as ApprovalAction,
        paymentType: String(row.countedAs),
      };
      if (!covered(kind, movedOfRow.get(name))) found.delete(name);
    }
  }
  // Issue 392: a payment that posted and was cancelled since keeps counting
  // for its days, when money went out by it; not what comes in.
  // Under a rule on entries only, issue 375's `moved` isn't read: for
  // paidOut alone, from the posting kept with the request, as above.
  const outOfEntry = new Map<string, Moved>();
  if (entries && !money) {
    const done = [...found.entries()].filter(
      ([, { row }]) =>
        row.referenceType === ModelNameEnum.JournalEntry && row.consumedAt
    );
    if (done.length) {
      const banks = await bankAccounts(fyo);
      const till = await tillOwnOf(
        fyo,
        done.map(([, { row }]) => String(row.referenceName))
      );
      for (const [name, { row }] of done) {
        const lines = linesIn(row.posting);
        const kept =
          row.countedAmount === null ? null : parseUnits(row.countedAmount);
        const content = foreignOf.get(name);
        const foreign =
          content && foreignMoves(fyo, content, lines ?? [], banks);
        outOfEntry.set(name, {
          ...(lines
            ? moneyMoved(
                lines,
                banks,
                till.get(String(row.referenceName)) ?? null
              )
            : { out: kept, in: kept }),
          ...(foreign ? { foreign } : {}),
        });
      }
    }
  }
  const paidOut = (row: Raw) => {
    if (!row.consumedAt || (row.action ?? 'submit') !== 'submit') return false;
    if (row.referenceType === ModelNameEnum.Payment)
      return typeOf(row.countedAs) === 'pay';
    const moved =
      movedOfRow.get(String(row.name)) ?? outOfEntry.get(String(row.name));
    return (
      row.referenceType === ModelNameEnum.JournalEntry &&
      !!moved &&
      // Issue 378: also foreign money at so low a rate that nothing posts.
      movesFor(PAYS, moved)
    );
  };
  const live = await liveOnes(fyo, [...found.values()], paidOut);
  const kept = await keptPlaces(fyo);
  for (const { row, keys: of, state } of live) {
    const other: Other = {
      schemaName: String(row.referenceType),
      name: String(row.referenceName),
      action: (row.action ?? 'submit') as ApprovalAction,
      paymentType: String(row.countedAs),
      amount: row.countedAmount === null ? null : parseUnits(row.countedAmount),
      moved: movedOfRow.get(String(row.name)) ?? null,
      foreign: foreignOf.get(String(row.name)) ?? null,
      date: row.countedDate === NO_DATE ? null : String(row.countedDate),
      asked: kept.get(String(row.name)) ?? {
        at: iso(row.created),
        id: String(row.name),
      },
      byDateOnly: false,
      state,
    };
    for (const key of of) others.of.get(key)!.push(other);
  }
  const recorded = new Set(
    live
      .filter(({ row }) => row.consumedAt)
      .map(({ row }) =>
        requestKey(row.referenceType, row.referenceName, row.action ?? 'submit')
      )
  );
  await addPosted(fyo, others, { rules, dated, since, recorded, money });
  return others;
}

const requestKey = (schemaName: unknown, name: unknown, action: unknown) =>
  JSON.stringify([schemaName, name, action]);

/** Rows of `schemaName` by name, in parts. */
async function rowsOf(
  fyo: Fyo,
  schemaName: string,
  field: string,
  values: string[],
  fields: string[],
  more: Record<string, unknown> = {}
): Promise<Raw[]> {
  const out: Raw[] = [];
  for (const some of inParts(values))
    out.push(
      ...((await fyo.db.getAllRaw(schemaName, {
        fields,
        filters: { ...more, [field]: ['in', some] } as never,
      })) as Raw[])
    );
  return out;
}

/**
 * Issue 268: a request made with the withdrawal of an approval stands where
 * that was asked for, if it asks for the same: so what was asked for in between
 * is judged as before. With other content it stands where it is.
 */
const keptPlaces = (fyo: Fyo): Promise<Map<string, Asked>> =>
  keptInRequest(fyo, 'keptPlaces', async () => {
    const out = new Map<string, Asked>();
    const rowsIn = (isBatch: boolean, id: string) =>
      rowsOf(
        fyo,
        isBatch ? 'AgentApprovalBatchItem' : 'AgentApproval',
        isBatch ? 'batch' : 'name',
        [id],
        ['name', 'referenceType', 'referenceName', 'contentHash', 'created']
      );
    // The oldest first: a request made so can be withdrawn too.
    for (const w of [...(await withdrawalsIn(fyo))].reverse()) {
      if (!w.newRequest || !w.isSigned) continue;
      const was = await rowsIn(w.isBatch, w.approval);
      for (const r of await rowsIn(w.newRequest.isBatch, w.newRequest.id)) {
        const old = was.find(
          (o) =>
            o.referenceType === r.referenceType &&
            o.referenceName === r.referenceName &&
            o.contentHash === r.contentHash
        );
        if (old)
          out.set(
            String(r.name),
            out.get(String(old.name)) ?? {
              at: iso(old.created),
              id: String(old.name),
            }
          );
      }
    }
    return out;
  });

/** Those that posted, or still could. */
async function liveOnes<T extends { table: Table; row: Raw }>(
  fyo: Fyo,
  found: T[],
  /** Issue 392: cancelled since, and still counted. */
  paidOut: (row: Raw) => boolean = () => false
): Promise<(T & { state: Other['state'] })[]> {
  const batches = new Map(
    (
      await rowsOf(
        fyo,
        'AgentApprovalBatch',
        'name',
        unique(found.map(({ row }) => row.batch)),
        ['name', 'status', 'supersededBy']
      )
    ).map((b) => [b.name, b])
  );
  const lapsed = new Set(
    found.some(({ row }) => !row.consumedAt)
      ? (
          (await fyo.db.getAllRaw('AgentApprovalEvent', {
            fields: ['approval'],
            filters: { kind: 'lapsed' },
          })) as { approval: unknown }[]
        ).map((e) => e.approval)
      : []
  );
  // Issue 268: these count on, whatever became of the draft.
  const withdrawn = new Set(
    (await withdrawalsIn(fyo)).flatMap((w) =>
      w.documents.map((d) => JSON.stringify([w.approval, docKey(d)]))
    )
  );
  /** Not cancelled; missing if it is deleted. */
  const stands = new Map<string, boolean>();
  for (const schemaName of unique(found.map(({ row }) => row.referenceType))) {
    const isOrder = schemaName === ModelNameEnum.PurchaseOrder;
    const names = found
      .filter(({ row }) => row.referenceType === schemaName)
      .map(({ row }) => row.referenceName);
    for (const r of await rowsOf(fyo, schemaName, 'name', unique(names), [
      'name',
      isOrder ? 'status' : 'cancelled',
    ]))
      stands.set(
        docKey({ schemaName, name: String(r.name) }),
        isOrder ? r.status !== 'cancelled' : !r.cancelled
      );
  }
  return found.flatMap((f) => {
    const { row } = f;
    const standing = stands.get(
      docKey({
        schemaName: String(row.referenceType),
        name: String(row.referenceName),
      })
    );
    if (
      !row.consumedAt &&
      withdrawn.has(
        JSON.stringify([
          row.batch ?? row.name,
          docKey({
            schemaName: String(row.referenceType),
            name: String(row.referenceName),
          }),
        ])
      )
    )
      return [{ ...f, state: 'withdrawn' as const }];
    if (standing === undefined) return [];
    if (!standing && row.action !== 'cancel')
      return paidOut(row) ? [{ ...f, state: 'cancelled' as const }] : [];
    if (row.consumedAt) return [{ ...f, state: 'posted' as const }];
    const batch = batches.get(row.batch);
    const status = f.table === 'AgentApproval' ? row.status : batch?.status;
    if (
      (status !== 'pending' && status !== 'approved') ||
      batch?.supersededBy ||
      lapsed.has(row.batch ?? row.name)
    )
      return [];
    return [{ ...f, state: status as Other['state'] }];
  });
}

/**
 * What was posted or cancelled without a request: from before this company
 * asked for approvals, by document date. And a purchase order below the
 * sign-off limit, which never needs one: by when it was confirmed, too.
 */
async function addPosted(
  fyo: Fyo,
  others: Others,
  args: {
    rules: ApprovalRule[];
    dated: readonly [string, string] | null;
    since: string;
    recorded: Set<string>;
    /** Issue 375: a payment kind may cover entries by their money. */
    money: boolean;
  }
) {
  const { rules, dated, since, recorded, money } = args;
  const banks = money ? await bankAccounts(fyo) : new Set<string>();
  const kinds = rules.flatMap((r) => r.kinds);
  const named = (by: string) =>
    [...others.of.keys()]
      .filter((k) => k.startsWith(`${by}:`))
      .map((k) => k.slice(by.length + 1));
  const parties = named('party');
  // As stored, a date is one of several texts: a day more on both sides.
  const stored = dated && [
    dateOf(dayOf(dated[0]) - 1),
    dateOf(dayOf(dated[1]) + 2),
  ];
  const inDates = stored && { date: ['>=', stored[0], '<=', stored[1]] };

  /** Those that no request posted. */
  const unasked = async <T extends Raw>(
    schemaName: string,
    action: ApprovalAction,
    rows: T[]
  ) => {
    const left = rows.filter(
      (r) => !recorded.has(requestKey(schemaName, r.name, action))
    );
    const asked = new Set<unknown>();
    for (const table of TABLES) {
      if (table === 'AgentApprovalBatchItem' && action !== 'submit') continue;
      const names = unique(left.map((r) => r.name));
      const of = await rowsOf(
        fyo,
        table,
        'referenceName',
        names,
        ['referenceName', 'consumedAt'],
        {
          referenceType: schemaName,
          ...(table === 'AgentApproval' ? { action } : {}),
        }
      );
      for (const r of of) if (r.consumedAt) asked.add(r.referenceName);
    }
    return left.filter((r) => !asked.has(r.name));
  };
  const add = (key: string, other: Other) => others.of.get(key)?.push(other);

  if (inDates)
    for (const schemaName of POSTABLE_SCHEMAS)
      for (const action of ['submit', 'cancel'] as const) {
        const byMoney =
          money && action === 'submit' && MONEY_MOVERS.includes(schemaName);
        if (
          !byMoney &&
          !kinds.some(
            (k) =>
              k.action === action &&
              (k.schemaName === schemaName || k.schemaName === 'any')
          )
        )
          continue;
        // Issue 375: an entry by each party on its rows too.
        const byLedger =
          schemaName === ModelNameEnum.JournalEntry
            ? {
                by: ['account', 'party'],
                table: ModelNameEnum.AccountingLedgerEntry,
              }
            : schemaName === ModelNameEnum.StockMovement
            ? { by: ['item'], table: ModelNameEnum.StockLedgerEntry }
            : null;
        const of = new Map<string, Set<string>>();
        for (const by of byLedger?.by ?? [])
          for (const r of await rowsOf(
            fyo,
            byLedger!.table,
            by,
            named(by),
            [by, 'referenceName'],
            { referenceType: schemaName, ...inDates }
          )) {
            const name = String(r.referenceName);
            const keys = of.get(name) ?? new Set();
            of.set(name, keys.add(`${by}:${String(r[by])}`));
          }
        const state = { submitted: true, cancelled: action === 'cancel' };
        const amount = INVOICES.includes(schemaName)
          ? 'baseGrandTotal'
          : schemaName === ModelNameEnum.Payment
          ? 'amount'
          : null;
        const rows = await unasked(
          schemaName,
          action,
          await rowsOf(
            fyo,
            schemaName,
            byLedger ? 'name' : 'party',
            byLedger ? [...of.keys()] : parties,
            [
              ...['name', 'date', 'created'],
              ...(byLedger ? [] : ['party']),
              ...(amount ? [amount] : []),
              ...(schemaName === ModelNameEnum.Payment ? ['paymentType'] : []),
              // A note is an invoice against another (Invoice.isReturn).
              ...(INVOICES.includes(schemaName)
                ? ['returnAgainst', 'currency', 'grandTotal']
                : []),
            ],
            byLedger ? state : { ...state, ...inDates }
          )
        );
        const debits = new Map<string, Raw[]>();
        if (!amount || byMoney)
          for (const r of await rowsOf(
            fyo,
            ModelNameEnum.AccountingLedgerEntry,
            'referenceName',
            unique(rows.map((r) => r.name)),
            ['referenceName', 'account', 'debit', 'credit', 'reverts'],
            { referenceType: schemaName }
          )) {
            if (r.reverts) continue;
            const name = String(r.referenceName);
            debits.set(name, [...(debits.get(name) ?? []), r]);
          }
        const sold = await soldAtTill(
          fyo,
          rows.map((r) => ({
            schemaName,
            name: String(r.name),
            action,
            paymentType: typeOf(r.paymentType),
            party: r.party,
          }))
        );
        const till =
          byMoney && schemaName === ModelNameEnum.JournalEntry
            ? await tillOwnOf(
                fyo,
                rows.map((r) => String(r.name))
              )
            : new Map<string, TillOwn>();
        // Issue 378: an entry's lines, as its content has them.
        const lines = new Map<string, Raw[]>();
        if (schemaName === ModelNameEnum.JournalEntry)
          for (const r of await rowsOf(
            fyo,
            ModelNameEnum.JournalEntryAccount,
            'parent',
            unique(rows.map((r) => r.name)),
            [
              ...['parent', 'account', 'currency', 'exchangeRate'],
              ...['debit', 'credit', 'foreignDebit', 'foreignCredit'],
              'isExchangeDifference',
            ]
          )) {
            const parent = String(r.parent);
            lines.set(parent, [...(lines.get(parent) ?? []), r]);
          }
        for (const r of rows) {
          const name = String(r.name);
          if (sold.has(docKey({ schemaName, name }))) continue;
          const counted = amount
            ? positive(String(r[amount]))
            : debitsOf((debits.get(name) ?? []) as { debit: unknown }[]);
          const foreign = foreignOnly(
            fyo,
            schemaName,
            lines.size ? { accounts: lines.get(name) } : r
          );
          let moved = byMoney
            ? moneyMoved(
                (debits.get(name) ?? []) as {
                  account: unknown;
                  debit: unknown;
                  credit: unknown;
                }[],
                banks,
                till.get(name) ?? null
              )
            : null;
          if (moved && foreign)
            moved = await withForeign(
              fyo,
              moved,
              name,
              foreign,
              (debits.get(name) ?? []) as { account: unknown }[],
              banks,
              true
            );
          for (const key of of.get(name) ?? [`party:${String(r.party)}`])
            add(key, {
              schemaName,
              name,
              action,
              paymentType: r.returnAgainst ? RETURN : typeOf(r.paymentType),
              amount: counted === null ? null : parseUnits(counted),
              moved,
              foreign,
              date: calendarDateString(r.date),
              asked: { at: iso(r.created), id: '' },
              byDateOnly: true,
              state: 'posted',
            });
        }
      }

  if (!kinds.some((k) => k.action === 'confirm') || !parties.length) return;
  const orders = await unasked(
    ModelNameEnum.PurchaseOrder,
    'confirm',
    (
      await rowsOf(fyo, ModelNameEnum.PurchaseOrder, 'party', parties, [
        ...['name', 'party', 'date', 'status', 'created'],
        ...['currency', 'exchangeRate', 'grandTotal'],
      ])
    ).filter((o) => o.status !== 'draft' && o.status !== 'cancelled')
  );
  if (!orders.length) return;
  const confirmed = new Map(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
        fields: ['targetName', 'created'],
        filters: {
          kind: 'OrderConfirmed',
          targetType: ModelNameEnum.PurchaseOrder,
          created: ['>=', since],
        },
      })) as Raw[]
    ).map((r) => [r.targetName, r.created])
  );
  for (const o of orders) {
    const total = orderCompanyTotal({
      ...{ fyo, currency: o.currency, exchangeRate: o.exchangeRate },
      grandTotal: fyo.pesa(String(o.grandTotal)),
    } as unknown as Doc);
    const units = positive(total);
    add(`party:${String(o.party)}`, {
      schemaName: ModelNameEnum.PurchaseOrder,
      name: String(o.name),
      action: 'confirm',
      paymentType: '',
      amount: units === null ? null : parseUnits(units),
      moved: null,
      foreign: foreignOnly(fyo, ModelNameEnum.PurchaseOrder, o),
      date: calendarDateString(o.date),
      asked: { at: iso(confirmed.get(o.name) ?? o.created), id: '' },
      byDateOnly: false,
      state: 'posted',
    });
  }
}
