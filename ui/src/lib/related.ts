/**
 * Issue 231: a record's related records, as the "Related records" card shows
 * them (components/RelatedRecords.vue), with no Vue and no session (tested
 * in ui/tests/testRelatedRecords231.spec.ts).
 *
 * The server says how each record is related (agent-tools/relatedRecords.ts,
 * the document view's `related`). Here, per Product/UX's answer (team/task/
 * lp1/231/PRODUCTUX-231.md):
 * - **the order** (A): money first (what the entry's lines settle, then what
 *   they revalue or correct), then its links, its bank line, then the
 *   entries that link to it; a cancelled or missing record last within its
 *   relation (S4);
 * - **the amount** (S2-2): a settling row's figure is what the line settles;
 *   any other row's is the record's own total, said as its total; never one
 *   bare column for both;
 * - **the party** only when it differs from the entry's (SettlesList's
 *   rule); a journal entry's row gives its remark instead (B);
 * - **a badge** only when the record isn't posted;
 * - **on an approval** (S2-1): only the rows the approval signs are marked
 *   (what the lines settle or revalue, and the header links); a bank line,
 *   a correction's invoice and an incoming link are said not to be part of
 *   it. On a request made stale, the signed links are listed, with the ones
 *   added or removed since marked (S3-4);
 * - **the hint** (S2-3, D): a draft journal entry related to nothing says
 *   so where the reader can act: its drafter gets the picker; anyone else
 *   is told who links (the agent, or the person who drafted it).
 */
import { contentOf } from './view';
import type { PaymentMoney, Snapshot } from './view';

export type RelatedHow =
  | 'settles'
  | 'revalues'
  | 'corrects'
  | 'linked'
  | 'bankLine'
  | 'linkedHere'
  | 'correctedBy'
  /** Issue 301: an entry that moves a bill's part to a later year. */
  | 'movesPartOf'
  | 'partMovedBy';

export interface RelatedRecord {
  schemaName: string;
  name: string;
  how: RelatedHow;
  line?: number;
  settled?: string;
  status: 'draft' | 'posted' | 'cancelled' | 'missing';
  date: string | null;
  party: string | null;
  total: string | null;
  /** Task ac1 (issue 245): a payment with a write-off: what moved, not `total`. */
  payment?: PaymentMoney;
  currency: string | null;
  isReturn?: boolean;
  kind?: string | null;
  remark?: string | null;
}

/** Product/UX A: money first, then context, then what points here. */
export const RELATION_ORDER: RelatedHow[] = [
  'settles',
  'revalues',
  'corrects',
  'movesPartOf',
  'linked',
  'bankLine',
  'linkedHere',
  'correctedBy',
  'partMovedBy',
];

/** The rows an approval signs: the lines' references and the links. */
const SIGNED: RelatedHow[] = ['settles', 'revalues', 'linked'];

export interface RelatedRow extends RelatedRecord {
  /** The figure and what it is: never one bare column for both (S2-2). */
  amount: {
    kind: 'settled' | 'total';
    value: string;
    currency: string | null;
  } | null;
  /** The party when it differs from the entry's, or an entry's remark. */
  detail: string | null;
  /** Shown only when the record isn't posted. */
  badge: 'draft' | 'cancelled' | 'missing' | null;
  /** On an approval: signed (true) or not part of it (false); else null. */
  signed: boolean | null;
  /** On a stale request: a link added or removed since it was signed. */
  change: 'added' | 'removed' | null;
}

export interface LinkKey {
  schemaName: string;
  name: string;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);
const keyOf = (l: LinkKey) => `${l.schemaName}/${l.name}`;

function readPayment(raw: unknown): { payment?: PaymentMoney } {
  const p = (raw ?? {}) as Record<string, unknown>;
  const moved = str(p.moved);
  const writtenOff = str(p.writtenOff);
  const settled = str(p.settled);
  const { paymentType } = p;
  return (paymentType === 'Receive' || paymentType === 'Pay') &&
    moved &&
    writtenOff &&
    settled
    ? { payment: { paymentType, moved, writtenOff, settled } }
    : {};
}

/** The document view's `related`, kept to what the card reads. */
export function readRelated(raw: unknown): RelatedRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((r) => {
    if (!r || typeof r !== 'object') return [];
    const o = r as Record<string, unknown>;
    const how = o.how as RelatedHow;
    if (!RELATION_ORDER.includes(how)) return [];
    const schemaName = str(o.schemaName);
    const name = str(o.name);
    if (!schemaName || !name) return [];
    const status = ['draft', 'posted', 'cancelled', 'missing'].includes(
      String(o.status)
    )
      ? (o.status as RelatedRecord['status'])
      : 'missing';
    return [
      {
        schemaName,
        name,
        how,
        ...(typeof o.line === 'number' ? { line: o.line } : {}),
        ...(str(o.settled) ? { settled: String(o.settled) } : {}),
        status,
        date: str(o.date),
        party: str(o.party),
        total: str(o.total),
        ...readPayment(o.payment),
        currency: str(o.currency),
        ...(o.isReturn ? { isReturn: true } : {}),
        kind: str(o.kind),
        remark: str(o.remark),
      },
    ];
  });
}

/** The links an approval's snapshot signed (null: it signed none). */
export function signedLinks(
  snapshot: Snapshot | null | undefined
): LinkKey[] | null {
  const links = contentOf(snapshot).links;
  if (!Array.isArray(links)) return null;
  return links.flatMap((l) => {
    const o = (l ?? {}) as Record<string, unknown>;
    const schemaName = str(o.linkedType) ?? str(o.schemaName);
    const name = str(o.linkedName) ?? str(o.name);
    return schemaName && name ? [{ schemaName, name }] : [];
  });
}

function row(
  r: RelatedRecord,
  entryParty: string | null,
  companyCurrency: string | null
): RelatedRow {
  const same =
    r.party !== null &&
    entryParty !== null &&
    r.party.trim() === entryParty.trim();
  return {
    ...r,
    amount:
      r.how === 'settles' && r.settled
        ? { kind: 'settled', value: r.settled, currency: companyCurrency }
        : r.total !== null
        ? { kind: 'total', value: r.total, currency: r.currency }
        : null,
    detail:
      r.schemaName === 'JournalEntry'
        ? r.remark ?? null
        : same
        ? null
        : r.party,
    badge: r.status === 'posted' ? null : r.status,
    signed: null,
    change: null,
  };
}

/**
 * The card's rows, in Product/UX's order. On an approval, `signed` is the
 * snapshot's links (signedLinks): each row says whether the approval signs
 * it, and links added or removed since are marked.
 */
export function relatedRows(
  records: RelatedRecord[],
  opts: {
    entryParty?: string | null;
    companyCurrency?: string | null;
    approval?: { signed: LinkKey[] | null } | null;
  } = {}
): RelatedRow[] {
  const entryParty = opts.entryParty ?? null;
  const currency = opts.companyCurrency ?? null;
  let rows = records.map((r) => row(r, entryParty, currency));
  if (opts.approval) {
    const signed = opts.approval.signed ?? [];
    const signedKeys = new Set(signed.map(keyOf));
    const live = new Set(records.filter((r) => r.how === 'linked').map(keyOf));
    rows = rows.map((r) => ({
      ...r,
      signed:
        r.how === 'linked' ? signedKeys.has(keyOf(r)) : SIGNED.includes(r.how),
      change: r.how === 'linked' && !signedKeys.has(keyOf(r)) ? 'added' : null,
    }));
    for (const s of signed)
      if (!live.has(keyOf(s)))
        rows.push({
          schemaName: s.schemaName,
          name: s.name,
          how: 'linked',
          status: 'posted',
          date: null,
          party: null,
          total: null,
          currency: null,
          amount: null,
          detail: null,
          badge: null,
          signed: true,
          change: 'removed',
        });
  }
  const last = (r: RelatedRow) =>
    r.status === 'cancelled' || r.status === 'missing' ? 1 : 0;
  return rows
    .map((r, i) => ({ r, i }))
    .sort(
      (a, b) =>
        RELATION_ORDER.indexOf(a.r.how) - RELATION_ORDER.indexOf(b.r.how) ||
        last(a.r) - last(b.r) ||
        a.i - b.i
    )
    .map(({ r }) => r);
}

/** Whether a stale request's links differ from what it signed. */
export function linksChanged(rows: RelatedRow[]): boolean {
  return rows.some((r) => r.change !== null);
}

/**
 * Product/UX S3-3: whether the entry's own lines already relate it (a line
 * `against` an invoice, a revaluation's line, a held tax line).
 */
export function linesRelate(content: Snapshot | null | undefined): boolean {
  const lines = contentOf(content).accounts;
  return (
    Array.isArray(lines) &&
    lines.some((l) => {
      const o = (l ?? {}) as Record<string, unknown>;
      return Boolean(str(o.referenceName) || str(o.heldTaxOf));
    })
  );
}

/** Who drafted it, from the history's `drafted` event (`by`). */
export type Drafter =
  | { kind: 'person'; name: string }
  | { kind: 'agent'; id: string }
  | { kind: 'unknown' };

export function drafterOf(by: string | null | undefined): Drafter {
  const b = str(by);
  if (!b) return { kind: 'unknown' };
  if (b.startsWith('human:'))
    return { kind: 'person', name: b.slice(6).trim() };
  return { kind: 'agent', id: b };
}

/**
 * The hint for a draft journal entry related to nothing (S2-3, D): null when
 * it isn't one. `own`: the reader drafted it and can link here; `agent` /
 * `person`: someone else links (named); `unknown`: no one known.
 */
export function relatedHint(opts: {
  schemaName: string;
  draft: boolean;
  content: Snapshot | null | undefined;
  records: RelatedRecord[];
  drafter: Drafter;
  /** The reader's own sign-in name (null: not known). */
  me: string | null;
  same: (a: string, b: string) => boolean;
}):
  | { kind: 'own' }
  | { kind: 'agent'; agent: string }
  | { kind: 'person'; person: string }
  | { kind: 'unknown' }
  | null {
  if (opts.schemaName !== 'JournalEntry' || !opts.draft) return null;
  const outgoing = opts.records.some(
    (r) => !['linkedHere', 'correctedBy', 'partMovedBy'].includes(r.how)
  );
  if (outgoing || linesRelate(opts.content)) return null;
  const d = opts.drafter;
  if (d.kind === 'person')
    return opts.me && opts.same(d.name, opts.me)
      ? { kind: 'own' }
      : { kind: 'person', person: d.name };
  if (d.kind === 'agent') return { kind: 'agent', agent: d.id };
  return { kind: 'unknown' };
}

/** Whether the reader may change a saved draft's links (their own draft). */
export function ownDraft(
  drafter: Drafter,
  me: string | null,
  same: (a: string, b: string) => boolean
): boolean {
  return drafter.kind === 'person' && !!me && same(drafter.name, me);
}

/** The types a journal entry may link, in the picker's order. */
export const LINKABLE = [
  'SalesInvoice',
  'PurchaseInvoice',
  'Payment',
  'JournalEntry',
  'BankStatementLine',
] as const;

/** At most this many links (the core's MAX_JOURNAL_LINKS). */
export const MAX_LINKS = 20;

/** The links as the tools take them. */
export function linksBody(
  chips: LinkKey[]
): { schemaName: string; name: string }[] {
  return chips.map((c) => ({ schemaName: c.schemaName, name: c.name }));
}

/**
 * The core's refusal of one link (`details.field` "links[i]"), for its chip
 * (S3-2): the index and the code, or null when it names no chip.
 */
export function chipRefusal(
  details: unknown
): { index: number; code: string | null } | null {
  const d = (details ?? {}) as { field?: unknown; linkCode?: unknown };
  const m = /^links\[(\d+)\]$/.exec(String(d.field ?? ''));
  if (!m) return null;
  return { index: Number(m[1]), code: str(d.linkCode) };
}

/**
 * What a picked record shows in the picker's results and on its chip
 * (S3-1): its number, then date, party (an entry: its remark) and amount.
 */
export function candidateFacts(r: RelatedRecord): {
  date: string | null;
  who: string | null;
  total: string | null;
  currency: string | null;
} {
  return {
    date: r.date,
    who: r.schemaName === 'JournalEntry' ? r.remark ?? null : r.party,
    total: r.total,
    currency: r.currency,
  };
}

/** The codes the picker says in its own words (linkedRecords.refused.*). */
const REFUSAL_CODES = [
  'JOURNAL_LINK_NOT_FOUND',
  'JOURNAL_LINK_TWICE',
  'JOURNAL_LINK_TOO_MANY',
  'JOURNAL_LINK_DRAFT',
  'JOURNAL_LINK_SELF',
  'JOURNAL_LINK_SETTLED_BY_LINE',
  'JOURNAL_LINK_BANK_LINE',
  'JOURNAL_LINK_CORRECTS',
];

/** A chip's refusal in words: its code's, else the core's message. */
export function refusalText(
  tr: (key: string, params?: Record<string, string | number>) => string,
  code: string | null,
  message: string
): string {
  return code && REFUSAL_CODES.includes(code)
    ? tr(`linkedRecords.refused.${code}`)
    : tr('linkedRecords.refused.notLinked', { message });
}

/**
 * Product/UX S3-5: a batch item's compact card, from what the batch stored:
 * the settles of its summary (settlesOf) and the links its snapshot signed;
 * nothing read live per item.
 */
export function batchRelatedRows(
  settles: {
    invoice: { schemaName: string; name: string };
    party: string | null;
    amount: string;
  }[],
  snapshot: Snapshot | null | undefined,
  entryParty: string | null,
  companyCurrency: string | null
): RelatedRow[] {
  const records: RelatedRecord[] = [
    ...settles.map((s) => ({
      schemaName: s.invoice.schemaName,
      name: s.invoice.name,
      how: 'settles' as const,
      settled: s.amount,
      status: 'posted' as const,
      date: null,
      party: s.party,
      total: null,
      currency: null,
    })),
    ...(signedLinks(snapshot) ?? []).map((l) => ({
      schemaName: l.schemaName,
      name: l.name,
      how: 'linked' as const,
      status: 'posted' as const,
      date: null,
      party: null,
      total: null,
      currency: null,
    })),
  ];
  return relatedRows(records, { entryParty, companyCurrency });
}
