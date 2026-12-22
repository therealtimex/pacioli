/**
 * Pacioli (issue 265, task co1 round 2 step 4): what each line of a
 * cooperative's posted invoice or journal entry was for: business with
 * members (the decree's five purposes, Decree 113/2024 Art. 20), with
 * others, or for the indivisible fund.
 *
 * One function answers it, for the year's split, the page and the agent:
 * 1. the newest decision in force on the posted line (CooperativeMark);
 * 2. else the line's own `cooperativePurpose`, approved with the document;
 * 3. else null: the account's default side decides, where the ledger is
 *    split.
 *
 * **A return reads its original** (core-dev's S3-1): its line counts by the
 * same function on the original's lines it takes back, when counted. Its
 * own copy is only for the approver to see and sign. So a sale marked after
 * its return was posted takes the return with it.
 *
 * A mark that no longer finds its line, or whose line is no longer what was
 * marked (account, amount, item), isn't counted, and is named. Marks are
 * read once for a reader: make one for each calculation.
 */
import type { Fyo } from 'fyo';
import type { Invoice } from 'models/baseModels/Invoice/Invoice';
import { LineValues } from 'models/cooperative/lineValues';
import { q, Q } from 'models/ownership/dayShares';
import { ModelNameEnum } from 'models/types';
import type { Money } from 'pesa';

export const COOPERATIVE_MARK = 'CooperativeMark';
export const LINE_PURPOSE = 'cooperativePurpose';

export const MEMBER_PURPOSES = [
  'member-goods',
  'member-services',
  'member-produce',
  'member-brokering',
  'member-loan',
] as const;
export const PURPOSES = [...MEMBER_PURPOSES, 'others', 'fund'] as const;
export type CooperativePurpose = typeof PURPOSES[number];
export type CooperativeSide = 'members' | 'others' | 'fund';

export const isPurpose = (v: unknown): v is CooperativePurpose =>
  (PURPOSES as readonly unknown[]).includes(v);
export const sideOfPurpose = (p: CooperativePurpose): CooperativeSide =>
  p === 'others' || p === 'fund' ? p : 'members';

/** The documents whose lines carry a purpose, with their line tables. */
const LINE_TABLES: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: 'SalesInvoiceItem',
  [ModelNameEnum.PurchaseInvoice]: 'PurchaseInvoiceItem',
  [ModelNameEnum.JournalEntry]: 'JournalEntryAccount',
};
/**
 * Stock documents: goods written off, or shipped on no invoice. Their cost
 * is posted for the whole document, so what is marked is its amount on an
 * income or expense account, and the line's name is that account's.
 */
export const STOCK_DOCUMENTS: readonly string[] = [
  ModelNameEnum.StockMovement,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
];
/** Every document type the owner can mark. */
export const MARKED_DOCUMENTS = [
  'SalesInvoice',
  'PurchaseInvoice',
  'JournalEntry',
  'StockMovement',
  'Shipment',
  'PurchaseReceipt',
] as const;
export const hasLinePurposes = (documentType: string): boolean =>
  (MARKED_DOCUMENTS as readonly string[]).includes(documentType);

/** What a mark remembers of its line, to know it again. */
export interface LineFingerprint {
  account: string;
  /** In the document's currency; a journal line's is debit less credit. */
  amount: string;
  item: string;
}

export interface PostedLine extends LineFingerprint {
  /** The line's row name, which stays the same once posted. */
  line: string;
  /** Its own `cooperativePurpose`, or null. */
  own: CooperativePurpose | null;
  /** Millionths of a unit, never below zero; 0 on a journal line. */
  units: bigint;
}

/** Where a purpose comes from; `default`: none is given. */
export type PurposeSource = 'mark' | 'line' | 'default';

export interface PurposePart {
  purpose: CooperativePurpose | null;
  from: PurposeSource;
  /**
   * As the owner marked it: the member of a household a sale was to, or
   * whom an entry's income is from.
   */
  member: string;
  /** The part of the line it covers; a line's parts add up to 1. */
  share: Q;
}

export interface LinePurpose extends PostedLine {
  /** What it was worth after its discounts (lineValues.ts). */
  value: string;
  /** What its account's row holds of it. */
  posted: string;
  /** Where its invoice posts a discount that isn't in the lines' rows. */
  discountAccount: string;
  /** One part, except a return's line that takes back several lines. */
  parts: PurposePart[];
  /** A return whose own copy isn't what its original's line counts as. */
  copyDiffers: boolean;
}

type Purposed = Omit<LinePurpose, 'value' | 'posted' | 'discountAccount'>;

export interface MarkInForce extends LineFingerprint {
  row: string;
  change: string;
  documentType: string;
  document: string;
  line: string;
  purpose: CooperativePurpose;
  /** The member the owner named, for themselves or for their household. */
  member: string;
  ofHousehold: boolean;
  approverId: string;
  reason: string;
}

/**
 * Why a mark in force isn't counted: `line` its document has no such line;
 * `changed` the line isn't what was marked; `return` it is on a return,
 * which counts as its original does; `purpose` a purpose Pacioli doesn't
 * know.
 */
export interface MarkNotCounted {
  mark: MarkInForce;
  why: 'line' | 'changed' | 'return' | 'purpose';
}

const purposeOrNull = (v: unknown) => (isPurpose(v) ? v : null);
const text = (v: unknown) => String(v ?? '');
const keyOf = (documentType: string, document: string) =>
  `${documentType}\n${document}`;
const WHOLE_LINE: Q = { n: 1n, d: 1n };

type Rows = Record<string, unknown>[];
type LinesByDocument = Map<string, PostedLine[]>;

/** Stock documents' amounts on income and expense accounts, by account. */
async function stockLines(
  fyo: Fyo,
  documentType: string,
  document?: string
): Promise<LinesByDocument> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['referenceName', 'account', 'debit', 'credit'],
    filters: {
      referenceType: documentType,
      ...(document === undefined ? {} : { referenceName: document }),
      reverted: false,
    } as never,
  })) as Rows;
  if (!rows.length) return new Map();
  const split = new Set(
    (
      (await fyo.db.getAllRaw(ModelNameEnum.Account, {
        fields: ['name'],
        filters: { rootType: ['in', ['Income', 'Expense']] } as never,
      })) as Rows
    ).map((a) => text(a.name))
  );
  const money = (v: unknown) => fyo.pesa(text(v) || '0');
  const documents = new Map<string, Map<string, Money>>();
  for (const r of rows) {
    const account = text(r.account);
    if (!split.has(account)) continue;
    const name = text(r.referenceName);
    const net = documents.get(name) ?? new Map<string, Money>();
    net.set(
      account,
      (net.get(account) ?? money(0)).add(money(r.debit)).sub(money(r.credit))
    );
    documents.set(name, net);
  }
  return new Map(
    [...documents].map(([name, net]) => [
      name,
      [...net].map(([account, amount]) => ({
        line: account,
        account,
        amount: amount.store,
        item: '',
        own: null,
        units: 0n,
      })),
    ])
  );
}

/** The lines of one stored document, or of all of a type in one read. */
async function linesByDocument(
  fyo: Fyo,
  documentType: string,
  document?: string
): Promise<LinesByDocument> {
  if (STOCK_DOCUMENTS.includes(documentType))
    return stockLines(fyo, documentType, document);
  const out: LinesByDocument = new Map();
  const table = LINE_TABLES[documentType];
  if (!table) return out;
  const journal = documentType === (ModelNameEnum.JournalEntry as string);
  const own = !!fyo.getField(table, LINE_PURPOSE);
  const rows = (await fyo.db.getAllRaw(table, {
    fields: [
      'name',
      'parent',
      'account',
      ...(journal ? ['debit', 'credit'] : ['item', 'amount', 'quantity']),
      ...(own ? [LINE_PURPOSE] : []),
    ],
    ...(document === undefined ? {} : { filters: { parent: document } }),
    orderBy: 'idx',
    order: 'asc',
  })) as Rows;
  const money = (v: unknown) => fyo.pesa(text(v) || '0');
  for (const r of rows) {
    const line = {
      line: text(r.name),
      account: text(r.account),
      amount: (journal ? money(r.debit).sub(money(r.credit)) : money(r.amount))
        .store,
      item: text(r.item),
      own: purposeOrNull(r[LINE_PURPOSE]),
      units: millionths(Number(r.quantity ?? 0)),
    };
    const seen = out.get(text(r.parent));
    if (seen) seen.push(line);
    else out.set(text(r.parent), [line]);
  }
  return out;
}

/** The lines of a stored document, in their order. */
export async function postedLines(
  fyo: Fyo,
  documentType: string,
  document: string
): Promise<PostedLine[]> {
  const lines = await linesByDocument(fyo, documentType, document);
  return lines.get(document) ?? [];
}

/** Every mark not withdrawn, the newest one of each line. */
export async function marksInForce(fyo: Fyo): Promise<MarkInForce[]> {
  if (!fyo.schemaMap[COOPERATIVE_MARK]) return [];
  const rows = (await fyo.db.getAllRaw(COOPERATIVE_MARK, {
    fields: [
      'name',
      'documentType',
      'document',
      'line',
      'purpose',
      'member',
      'ofHousehold',
      'account',
      'amount',
      'item',
      'approverId',
      'reason',
      'actionId',
    ],
    filters: { withdrawn: false },
  })) as Record<string, unknown>[];
  const newest = new Map<string, MarkInForce>();
  for (const r of rows.sort((a, b) => Number(a.name) - Number(b.name)))
    newest.set(
      `${keyOf(text(r.documentType), text(r.document))}\n${text(r.line)}`,
      {
        row: text(r.name),
        change: text(r.actionId),
        documentType: text(r.documentType),
        document: text(r.document),
        line: text(r.line),
        purpose: r.purpose as CooperativePurpose,
        member: text(r.member),
        ofHousehold: !!r.ofHousehold,
        account: text(r.account),
        amount: text(r.amount),
        item: text(r.item),
        approverId: text(r.approverId),
        reason: text(r.reason),
      }
    );
  return [...newest.values()];
}

const sameLine = (a: LineFingerprint, b: LineFingerprint) =>
  a.account === b.account && a.amount === b.amount && a.item === b.item;

/** A quantity as whole millionths, for an exact share. */
const millionths = (n: number) => BigInt(Math.round(Math.abs(n) * 1_000_000));

/** Parts of the same purpose and source as one, their shares exact. */
function sharesOf(
  parts: (Omit<PurposePart, 'share'> & { of: bigint })[]
): PurposePart[] {
  const total = parts.reduce((s, p) => s + p.of, 0n);
  const by = new Map<string, typeof parts[number]>();
  for (const p of parts) {
    const k = `${p.purpose ?? ''}\n${p.from}\n${p.member}`;
    const seen = by.get(k);
    if (seen) seen.of += p.of;
    else by.set(k, { ...p });
  }
  return [...by.values()].map((p) => ({
    purpose: p.purpose,
    from: p.from,
    member: p.member,
    share: q(p.of, total),
  }));
}

export class LinePurposes {
  private readonly answers = new Map<string, Promise<LinePurpose[]>>();
  private readonly marks = new Map<string, MarkInForce[]>();
  private readonly lines = new Map<string, Promise<LinesByDocument>>();

  private constructor(
    private readonly fyo: Fyo,
    marks: MarkInForce[],
    private readonly values: LineValues,
    private readonly all: boolean
  ) {
    for (const m of marks) {
      const k = keyOf(m.documentType, m.document);
      this.marks.set(k, [...(this.marks.get(k) ?? []), m]);
    }
  }

  /**
   * The marks as they are now; make a new one for each calculation. `all`:
   * for one that asks about most documents, as the tables have no index on
   * a line's document: each is then read once, when first needed.
   */
  static async read(fyo: Fyo, scope?: 'all'): Promise<LinePurposes> {
    return new LinePurposes(
      fyo,
      await marksInForce(fyo),
      await LineValues.read(fyo),
      scope === 'all'
    );
  }

  private async linesOf(
    documentType: string,
    document: string
  ): Promise<PostedLine[]> {
    if (!this.all) return postedLines(this.fyo, documentType, document);
    let lines = this.lines.get(documentType);
    if (!lines) {
      lines = linesByDocument(this.fyo, documentType);
      this.lines.set(documentType, lines);
    }
    return (await lines).get(document) ?? [];
  }

  /** What each line of a posted document counts as. */
  of(documentType: string, document: string): Promise<LinePurpose[]> {
    const k = keyOf(documentType, document);
    let answer = this.answers.get(k);
    if (!answer) {
      answer = this.valued(documentType, document);
      this.answers.set(k, answer);
    }
    return answer;
  }

  /** The marks in force that count nowhere, with why. */
  async notCounted(): Promise<MarkNotCounted[]> {
    const out: MarkNotCounted[] = [];
    for (const marks of this.marks.values()) {
      const { documentType, document } = marks[0];
      const lines = await this.linesOf(documentType, document);
      const back = !!(await this.originalOf(documentType, document));
      for (const mark of marks) {
        const line = lines.find((l) => l.line === mark.line);
        const why = !line
          ? 'line'
          : !sameLine(line, mark)
          ? 'changed'
          : back
          ? 'return'
          : !isPurpose(mark.purpose)
          ? 'purpose'
          : null;
        if (why) out.push({ mark, why });
      }
    }
    return out;
  }

  private async valued(
    documentType: string,
    document: string
  ): Promise<LinePurpose[]> {
    const lines = await this.answer(documentType, document);
    const values = await this.values.of(documentType, document);
    return lines.map((l) => {
      const v = values?.find((x) => x.line === l.line);
      return {
        ...l,
        value: v?.value ?? l.amount,
        posted: v?.posted ?? l.amount,
        discountAccount: v?.discountAccount ?? '',
      };
    });
  }

  private async answer(
    documentType: string,
    document: string
  ): Promise<Purposed[]> {
    const lines = await this.linesOf(documentType, document);
    const original = await this.originalOf(documentType, document);
    if (original && STOCK_DOCUMENTS.includes(documentType)) {
      const sent = await this.of(documentType, original);
      return lines.map((l) => ({
        ...l,
        parts: sent.find((x) => x.line === l.line)?.parts ?? [
          { purpose: null, from: 'default', member: '', share: WHOLE_LINE },
        ],
        copyDiffers: false,
      }));
    }
    if (original)
      return this.asOriginal(documentType, document, original, lines);
    const marks = this.marks.get(keyOf(documentType, document)) ?? [];
    return lines.map((l) => {
      const mark = marks.find(
        (m) => m.line === l.line && sameLine(l, m) && isPurpose(m.purpose)
      );
      return {
        ...l,
        parts: [
          {
            purpose: mark?.purpose ?? l.own,
            from: mark ? 'mark' : l.own ? 'line' : 'default',
            member: mark?.member ?? '',
            share: WHOLE_LINE,
          },
        ],
        copyDiffers: false,
      };
    });
  }

  /** The posted invoice, shipment or receipt `document` returns, or null. */
  private async originalOf(
    documentType: string,
    document: string
  ): Promise<string | null> {
    if (
      documentType === (ModelNameEnum.JournalEntry as string) ||
      documentType === (ModelNameEnum.StockMovement as string)
    )
      return null;
    const [row] = (await this.fyo.db.getAllRaw(documentType, {
      fields: ['returnAgainst'],
      filters: { name: document },
    })) as { returnAgainst?: unknown }[];
    return text(row?.returnAgainst) || null;
  }

  /**
   * A return's lines as the original's lines they take back, by quantity:
   * the invoice's own allocation, after the posted returns before this one.
   * A line that takes nothing back there (an item the sale never had) keeps
   * its own purpose.
   */
  private async asOriginal(
    documentType: string,
    document: string,
    original: string,
    lines: PostedLine[]
  ): Promise<Purposed[]> {
    const sold = await this.of(documentType, original);
    const sale = (await this.fyo.doc.getDoc(documentType, original)) as Invoice;
    const back = (await this.fyo.doc.getDoc(documentType, document)) as Invoice;
    const returns = await sale.getSubmittedReturns();
    const at = returns.findIndex((r) => r.name === document);
    const takes = await back.getReturnTakes(
      sale,
      at < 0 ? returns : returns.slice(0, at)
    );
    return lines.map((l, i) => {
      const from = (takes[i] ?? []).flatMap((take) =>
        (sold[take.line]?.parts ?? []).map((p) => ({
          purpose: p.purpose,
          from: p.from,
          member: p.member,
          // A sale's line has one part, so its share is the whole take.
          of: millionths(take.quantity),
        }))
      );
      if (!from.some((p) => p.of > 0n))
        return {
          ...l,
          parts: [
            {
              purpose: l.own,
              from: l.own ? 'line' : 'default',
              member: '',
              share: WHOLE_LINE,
            },
          ],
          copyDiffers: false,
        };
      const parts = sharesOf(from);
      return {
        ...l,
        parts,
        copyDiffers: !!l.own && parts.some((p) => p.purpose !== l.own),
      };
    });
  }
}
