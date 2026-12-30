/**
 * Issue 237: the words for an open control finding beside a document (a
 * possible duplicate bill or payment) on the approval pages. Information
 * only: approving stays the person's call, and nothing here is signed.
 */
import { amt } from './format';
import type { ControlFinding } from './view';

type T = (key: string, params?: Record<string, string | number>) => string;

/**
 * Issue 237 round 2: the rules these pages have words for. The journal-entry
 * and price rules reach the agent (its draft answers, the approval view's
 * data) but are shown here with round 3's screens, Product/UX first.
 */
const SHOWN_RULES: ReadonlySet<string> = new Set([
  'DUPLICATE_BILL',
  'DUPLICATE_PAYMENT',
]);

/** The findings a page shows: the duplicate rules only (round 2). */
export function shownFindings(
  findings: ControlFinding[] | undefined
): ControlFinding[] {
  return (findings ?? []).filter((f) => SHOWN_RULES.has(f.rule));
}

/**
 * The documents the shown rules read (bills and payments). "Couldn't be
 * checked" names duplicates only, so it is said only for these: a journal
 * entry's page promises no check it doesn't show (verifier 237 r2 S3-3;
 * the lead's R2 (1)).
 */
const SHOWN_TYPES: ReadonlySet<string> = new Set([
  'PurchaseInvoice',
  'Payment',
]);

/** Whether the page's rules read this type. */
export const isShownType = (schemaName: string | undefined) =>
  !!schemaName && SHOWN_TYPES.has(schemaName);

/** `unavailable` when the page's rules read this type, else undefined. */
export function shownUnavailable(
  schemaName: string | undefined,
  unavailable: string | undefined
): string | undefined {
  return isShownType(schemaName) ? unavailable : undefined;
}

/**
 * Product/UX 237 r2 S4-3: the supplier's statement for the weeks around a
 * document's date, to check by hand when the checks could not run.
 */
export function statementAround(
  party: string,
  date: string
): { name: string; query: { party: string; from: string; to: string } } {
  const t = Date.UTC(
    +date.slice(0, 4),
    +date.slice(5, 7) - 1,
    +date.slice(8, 10)
  );
  const at = (days: number) =>
    new Date(t + days * 86_400_000).toISOString().slice(0, 10);
  return {
    name: 'party-statement',
    query: { party, from: at(-30), to: at(30) },
  };
}

/**
 * One finding's sentence, naming the other documents, and the supplier
 * records when it spans more than one with the same tax ID.
 */
export function controlFindingLine(f: ControlFinding, t: T): string {
  const line = sentence(f, t);
  return f.suppliers?.length
    ? `${line} ${t('controlFindings.suppliers', {
        suppliers: f.suppliers.join(', '),
      })}`
    : line;
}

/** Issue 465: whether they are parts of one VAT invoice, for a person to tell. */
function partsWords(
  p: NonNullable<ControlFinding['maybeParts']>,
  t: T
): string {
  const sum = amt(p.together ?? '0', p.currency);
  return p.both.length
    ? t('controlFindings.partsSame', {
        items: p.both.join(', '),
        sum,
        rest: p.rest,
      })
    : t('controlFindings.partsOther', { sum });
}

function sentence(f: ControlFinding, t: T): string {
  const others = f.others.join(', ');
  if (f.rule === 'DUPLICATE_PAYMENT')
    return t('controlFindings.payment', { others });
  if (f.maybeParts?.together)
    return `${t('controlFindings.partsWith', { others })} ${partsWords(
      f.maybeParts,
      t
    )}`;
  if (f.strength === 'exact') {
    const what = (f.matchedBy ?? [])
      .map((k) => t(`controlFindings.by.${k}`))
      .join(t('controlFindings.andSeparator'));
    return t('controlFindings.billExact', { others, what });
  }
  return t('controlFindings.billLikely', { others });
}

/** A piece of a finding's sentence: words, or a document to link. */
export type FindingPart =
  | { text: string }
  | { doc: string; schemaName: string; glued: string };

/** The schema of a finding's other documents (all of one kind). */
export const othersSchema = (f: ControlFinding) =>
  f.rule === 'DUPLICATE_PAYMENT' ? 'Payment' : 'PurchaseInvoice';

/**
 * Product/UX 237 S3-1: the sentence in pieces, so the page can link each
 * other document. Punctuation right after a name goes with its link
 * (`glued`), so each side keeps a real space.
 */
export function controlFindingParts(f: ControlFinding, t: T): FindingPart[] {
  const mark = (i: number) => `\u0001${i}\u0002`;
  const line = controlFindingLine(
    { ...f, others: f.others.map((_, i) => mark(i)) },
    t
  );
  const out: FindingPart[] = [];
  const re = /\u0001(\d+)\u0002/g;
  let at = 0;
  for (let m = re.exec(line); m; m = re.exec(line)) {
    if (m.index > at) out.push({ text: line.slice(at, m.index) });
    const rest = line.slice(m.index + m[0].length);
    const glued = /^[^\s\u0001]*/.exec(rest)?.[0] ?? '';
    out.push({
      doc: f.others[Number(m[1])],
      schemaName: othersSchema(f),
      glued,
    });
    at = m.index + m[0].length + glued.length;
  }
  if (at < line.length) out.push({ text: line.slice(at) });
  return out;
}

// ------------------------------------------------------------ round 3
//
// Issue 237 round 3: the Control findings page (GET
// /api/view/control-findings) and the notes beside a document for every
// rule (Product/UX 237 r3).

/** The rules in the spec's order: the page's groups, duplicates first. */
export const RULE_ORDER = [
  'DUPLICATE_BILL',
  'DUPLICATE_PAYMENT',
  'UNSUPPORTED_MANUAL_JE',
  'UNUSUAL_PAIR',
  'PRICE_CREEP',
] as const;
export type FindingRule = typeof RULE_ORDER[number];
export type FindingStatus = 'open' | 'dismissed' | 'resolved';
/** Within a rule: open first, then dismissed, then resolved (S4). */
export const STATUS_ORDER: readonly FindingStatus[] = [
  'open',
  'dismissed',
  'resolved',
];
export const CATEGORIES = [
  'notDuplicate',
  'expectedPrice',
  'supportElsewhere',
  'correctAsBooked',
  'other',
] as const;
export type FindingCategory = typeof CATEGORIES[number];
/** The server's shortest note for a dismissal or an undo. */
export const MIN_NOTE = 10;
/** The journal-entry markers, most telling first (spec 04 §4.6). */
export const MARKER_ORDER = [
  'SELF_APPROVED',
  'POSTED_LATE',
  'UNUSUAL_PREPARER',
  'UNUSUAL_PAIR',
  'SELDOM_USED_ACCOUNT',
  'PERIOD_END',
  'ROUND_AMOUNT',
  'LITTLE_DESCRIPTION',
] as const;

export interface FindingAnswer {
  id: string;
  answer: 'dismissed' | 'undone';
  category: FindingCategory | null;
  note: string;
  answeredBy: string;
  answeredAt: string | null;
  samePerson: boolean;
  samePersonAs: ('approver' | 'drafter')[];
}
export interface LogFinding {
  rule: FindingRule;
  strength?: 'exact' | 'likely';
  markers?: string[];
  fingerprint: string;
  status: FindingStatus;
  subject: {
    schemaName: string;
    name: string;
    party?: string;
    date?: string;
    currency?: string;
    amount?: string;
  }[];
  facts: Record<string, unknown>;
  suppliers?: string[];
  resolvedBy?: { schemaName: string; name: string }[];
  answers: FindingAnswer[];
}
export interface ListChange {
  fingerprint: string;
  rule: string;
  documents: string[];
}
export interface ListChanges {
  added: ListChange[];
  removed: ListChange[];
  changed: (ListChange & { from: string; to: string })[];
}
export interface FindingSignOff {
  id: string;
  fromDate: string;
  toDate: string;
  note: string;
  signedBy: string;
  approverKind: string;
  credential: string;
  signedAt: string | null;
  ruleVersion: string;
  digest: string;
  changedSince: boolean;
  changes?: ListChanges;
}
export type StatusCounts = Record<FindingStatus, number>;
export interface ControlFindingsLog {
  fromDate: string;
  toDate: string;
  counts: Record<FindingRule, StatusCounts>;
  digest: string;
  signOffs: FindingSignOff[];
  findings: LogFinding[];
  cannotCheck: Partial<
    Record<FindingRule, { reason: string; count: number }[]>
  >;
  population: {
    purchaseInvoices: { examined: number; drafts: number };
    payments: { examined: number };
    journalEntries: {
      classes: { class: string; by?: string; count: number }[];
      manualOrUnknown: {
        examined: number;
        supported: number;
        openingEntries?: number;
      };
    };
    purchaseInvoiceLines: { examined: number };
  };
}

/** The whole period's counts by status (every rule). */
export function totalCounts(
  counts: Partial<Record<FindingRule, StatusCounts>>
): StatusCounts & { all: number } {
  const out = { open: 0, dismissed: 0, resolved: 0, all: 0 };
  for (const c of Object.values(counts)) {
    if (!c) continue;
    out.open += c.open;
    out.dismissed += c.dismissed;
    out.resolved += c.resolved;
  }
  out.all = out.open + out.dismissed + out.resolved;
  return out;
}

/**
 * The page's groups: one per rule with findings, in the spec's order;
 * within it open, dismissed, resolved (the server's order kept inside
 * each). `status` filters; 'all' keeps every finding (the default: the
 * sign-off covers all, Product/UX 237 r3 S4).
 */
export function findingGroups(
  findings: LogFinding[],
  status: FindingStatus | 'all' = 'all'
): { rule: FindingRule; findings: LogFinding[] }[] {
  return RULE_ORDER.map((rule) => ({
    rule,
    findings: STATUS_ORDER.flatMap((s) =>
      status === 'all' || status === s
        ? findings.filter((f) => f.rule === rule && f.status === s)
        : []
    ),
  })).filter((g) => g.findings.length);
}

/** The address's status filter, or 'all' when it says none or another. */
export const statusFilter = (v: unknown): FindingStatus | 'all' =>
  typeof v === 'string' && (STATUS_ORDER as readonly string[]).includes(v)
    ? (v as FindingStatus)
    : 'all';

/**
 * The categories the server accepts for a dismissal (Product/UX 237 r3
 * S3-2): an exact duplicate is notDuplicate or other only, so the page
 * can't reach CATEGORY_NOT_ALLOWED.
 */
export function allowedCategories(
  f: Pick<LogFinding, 'strength'>
): readonly FindingCategory[] {
  return f.strength === 'exact' ? ['notDuplicate', 'other'] : CATEGORIES;
}

/** A finding's latest answer, if any. */
export const latestAnswer = (f: Pick<LogFinding, 'answers'>) =>
  f.answers.length ? f.answers[f.answers.length - 1] : null;

/** A journal entry's markers, most telling first. */
export function orderedMarkers(markers: string[] | undefined): string[] {
  const rank = (m: string) => {
    const i = (MARKER_ORDER as readonly string[]).indexOf(m);
    return i < 0 ? MARKER_ORDER.length : i;
  };
  return [...(markers ?? [])].sort((a, b) => rank(a) - rank(b));
}

/** A finding's anchor on the page (the notes link to it). */
export const findingAnchor = (fingerprint: string) => `finding-${fingerprint}`;

/** The calendar month a date is in, as the page's period. */
export function monthOf(date: string): { from: string; to: string } {
  const y = +date.slice(0, 4);
  const m = +date.slice(5, 7);
  const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  return { from: `${date.slice(0, 7)}-01`, to: last };
}

/**
 * The page for a period, optionally at one finding (Product/UX 237 r3 Q2:
 * the address keeps the period and the filter).
 */
export function findingsPage(
  period: { from: string; to: string },
  fingerprint?: string,
  status?: FindingStatus | 'all'
) {
  return {
    name: 'control-findings',
    query: {
      from: period.from,
      to: period.to,
      ...(status && status !== 'all' ? { status } : {}),
    },
    ...(fingerprint ? { hash: `#${findingAnchor(fingerprint)}` } : {}),
  };
}

/**
 * The page's one-line summary of what moved since a sign-off (Product/UX
 * 237 r3 Q4): "1 new finding (PINV-0118), 1 resolved".
 */
export function changesWords(changes: ListChanges | undefined, t: T): string {
  if (!changes) return '';
  const docs = (c: ListChange[]) =>
    c.flatMap((x) => x.documents).filter((d, i, all) => all.indexOf(d) === i);
  const parts: string[] = [];
  if (changes.added.length)
    parts.push(
      t('controlFindings.page.changes.added', {
        count: changes.added.length,
        documents: docs(changes.added).join(', '),
      })
    );
  for (const to of STATUS_ORDER) {
    const moved = changes.changed.filter((c) => c.to === to);
    if (moved.length)
      parts.push(
        t(`controlFindings.page.changes.now.${to}`, {
          count: moved.length,
          documents: docs(moved).join(', '),
        })
      );
  }
  if (changes.removed.length)
    parts.push(
      t('controlFindings.page.changes.removed', {
        count: changes.removed.length,
        documents: docs(changes.removed).join(', '),
      })
    );
  return parts.join('; ');
}

/** The document beside which a finding's line is shown, for links. */
export const subjectSchema = (f: Pick<LogFinding, 'rule'>) =>
  f.rule === 'DUPLICATE_PAYMENT'
    ? 'Payment'
    : f.rule === 'DUPLICATE_BILL' || f.rule === 'PRICE_CREEP'
    ? 'PurchaseInvoice'
    : 'JournalEntry';

/**
 * Beside a document (Product/UX 237 r3 Q1): the findings that aren't
 * duplicates, each its own note; an entry's UNUSUAL_PAIR is left out when
 * the same entry is also unsupported (the pair is one of its markers).
 */
export function otherFindings(
  findings: ControlFinding[] | undefined
): ControlFinding[] {
  const all = (findings ?? []).filter((f) => !SHOWN_RULES.has(f.rule));
  const unsupported = all.some((f) => f.rule === 'UNSUPPORTED_MANUAL_JE');
  if (!unsupported) return all;
  // A draft's folded pair keeps its accounts in the entry's note
  // (Product/UX 237 r3b S2-1).
  const pairs = all.find((f) => f.rule === 'UNUSUAL_PAIR')?.draft?.pairs;
  return all
    .filter((f) => f.rule !== 'UNUSUAL_PAIR')
    .map((f) =>
      f.rule === 'UNSUPPORTED_MANUAL_JE' && f.draft && pairs
        ? { ...f, draft: { ...f.draft, pairs } }
        : f
    );
}

/**
 * After an answer (Product/UX 237 r3 S3-2): the next open finding after
 * `fingerprint` in the order the page showed (`order`), wrapping round,
 * read from the list as it is now (`now`); undefined when none is open.
 */
export function nextOpenFinding(
  order: LogFinding[],
  now: LogFinding[],
  fingerprint: string
): LogFinding | undefined {
  const at = order.findIndex((x) => x.fingerprint === fingerprint);
  return [...order.slice(at + 1), ...order.slice(0, Math.max(at, 0))]
    .map((x) => now.find((y) => y.fingerprint === x.fingerprint))
    .find((x): x is LogFinding => !!x && x.status === 'open');
}

/** Month end's reminder row: the kinds with open findings, "kind: n". */
export function openKindsWords(rules: Record<string, number>, t: T): string {
  return Object.entries(rules)
    .filter(([, n]) => n > 0)
    .map(([rule, n]) => `${t(`controlFindings.kind.${rule}`)}: ${n}`)
    .join('; ');
}

/**
 * A batch's quiet count (Product/UX 237 r3 Q1): the items with findings
 * that aren't duplicates; the attention count stays duplicates.
 */
export function itemsWithOtherFindings(
  items: { controlFindings?: ControlFinding[] }[]
): number {
  return items.filter((i) => otherFindings(i.controlFindings).length).length;
}

/**
 * Product/UX 237 r3b S2-1: a draft's figures in the note's words (a new
 * pair's accounts, a price rise's prices), '' when it has none.
 */
export function draftFigureWords(
  f: ControlFinding,
  t: T,
  money: (amount: string, currency?: string) => string,
  number: (value: string) => string = (v) => v
): string {
  const d = f.draft;
  if (!d) return '';
  const words: string[] = [];
  if (d.pairs?.length)
    words.push(
      t('controlFindings.note.pairs', {
        pairs: d.pairs.map((p) => t('controlFindings.page.pair', p)).join('; '),
      })
    );
  if (d.price)
    words.push(
      t('controlFindings.note.price', {
        item: d.price.item,
        price: money(d.price.price, d.price.currency),
        rise: number(d.price.risePercent),
        baseline: money(d.price.baseline, d.price.currency),
        since: t(
          `controlFindings.page.since.${
            d.price.reason === 'DRIFT' ? 'year' : 'recent'
          }`
        ),
      })
    );
  return words.join(' ');
}

/**
 * What moved between the list a person read and today's (the sign-off's
 * CONFLICT, Product/UX 237 r3 S3-1): by fingerprint and status.
 */
export function listDiff(
  before: LogFinding[],
  after: LogFinding[]
): ListChanges {
  const docs = (f: LogFinding) => f.subject.map((s) => s.name);
  const brief = (f: LogFinding) => ({
    fingerprint: f.fingerprint,
    rule: f.rule,
    documents: docs(f),
  });
  const was = new Map(before.map((f) => [f.fingerprint, f]));
  const is = new Map(after.map((f) => [f.fingerprint, f]));
  return {
    added: after.filter((f) => !was.has(f.fingerprint)).map(brief),
    removed: before.filter((f) => !is.has(f.fingerprint)).map(brief),
    changed: after
      .filter((f) => {
        const w = was.get(f.fingerprint);
        return w && w.status !== f.status;
      })
      .map((f) => ({
        ...brief(f),
        from: was.get(f.fingerprint)!.status,
        to: f.status,
      })),
  };
}

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v));

/**
 * A finding's line on the page, in the page's words (the documents are
 * linked beside it). `money` formats an amount in a currency, `number`
 * a plain number (a price rise's percent) in the page's language.
 */
export function pageFindingLine(
  f: LogFinding,
  t: T,
  money: (amount: string, currency?: string) => string,
  number: (value: string) => string = (v) => v
): string {
  const names = f.subject.map((s) => s.name).join(', ');
  const first = f.subject[0];
  if (f.rule === 'DUPLICATE_BILL' || f.rule === 'DUPLICATE_PAYMENT') {
    const what = ((f.facts.matchedBy as string[] | undefined) ?? [])
      .map((k) => t(`controlFindings.by.${k}`))
      .join(t('controlFindings.andSeparator'));
    const parts = f.facts.maybeParts as ControlFinding['maybeParts'];
    if (parts?.together)
      return `${t('controlFindings.partsAll', {
        documents: names,
      })} ${partsWords(parts, t)}`;
    const key =
      f.rule === 'DUPLICATE_PAYMENT'
        ? 'controlFindings.page.line.payment'
        : f.strength === 'exact'
        ? 'controlFindings.page.line.billExact'
        : 'controlFindings.page.line.billLikely';
    return t(key, { documents: names, what });
  }
  if (f.rule === 'UNSUPPORTED_MANUAL_JE')
    return t('controlFindings.page.line.unsupported', {
      document: names,
      amount: money(str(f.facts.totalDebit ?? first?.amount), first?.currency),
    });
  if (f.rule === 'UNUSUAL_PAIR') {
    const pairs = (
      (f.facts.pairs as { debit: string; credit: string }[] | undefined) ?? []
    )
      .map((p) => t('controlFindings.page.pair', p))
      .join('; ');
    return t('controlFindings.page.line.pair', { document: names, pairs });
  }
  const r = (
    f.facts.reasons as
      | { reason: string; baseline: string; risePercent: string }[]
      | undefined
  )?.[0];
  const currency = str(f.facts.currency) || undefined;
  return t('controlFindings.page.line.price', {
    document: names,
    item: str(f.facts.item),
    party: str(f.facts.party),
    price: money(str(f.facts.price), currency),
    rise: number(str(r?.risePercent)),
    baseline: money(str(r?.baseline), currency),
    since: t(
      `controlFindings.page.since.${r?.reason === 'DRIFT' ? 'year' : 'recent'}`
    ),
  });
}

/**
 * Product/UX 237 r3 S3-2: the fact the record will hold when the person
 * answering approved or drafted the entry ('' when not, or not known
 * here: only a journal entry's finding names its approver and drafter).
 */
export function samePersonWords(f: LogFinding, person: string, t: T): string {
  if (!person) return '';
  const doc = f.subject[0]?.name ?? '';
  const approved = str(f.facts.approver) === person;
  const drafted = str(f.facts.drafter) === person;
  if (approved && drafted)
    return t('controlFindings.page.samePerson.both', { document: doc });
  if (approved)
    return t('controlFindings.page.samePerson.approver', { document: doc });
  if (drafted)
    return t('controlFindings.page.samePerson.drafter', { document: doc });
  return '';
}

/** A month in the page's language, for "See all findings for {month}". */
export function monthWords(date: string, lang: string): string {
  try {
    return new Intl.DateTimeFormat(lang, {
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(`${date.slice(0, 7)}-01T00:00:00Z`));
  } catch {
    return date.slice(0, 7);
  }
}

/**
 * The note's link to the findings page for a document's month, or null
 * when there's no date or the sign-in may not open the page (Product/UX
 * 237 r3 S3-4: `may` is redirectFor(…, 'control-findings') === null).
 */
export function findingsLinkFor(
  date: string | null | undefined,
  lang: string,
  may: boolean
): { to: ReturnType<typeof findingsPage>; month: string } | null {
  if (!may || !date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return null;
  return { to: findingsPage(monthOf(date)), month: monthWords(date, lang) };
}

/**
 * A category's words key. `other` is said as `somethingElse`: a key never
 * ends like a plural form (.other), which the i18n check reads as one.
 */
export const categoryKey = (c: string) =>
  `controlFindings.category.${c === 'other' ? 'somethingElse' : c}`;
