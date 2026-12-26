/**
 * Issue 384: the lines of a posted invoice beside those it was approved and
 * posted with. Versions up to 0.4.57 worked the lines of a posted invoice out
 * again when its goods moved; the content of its approval still holds them.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { ModelNameEnum } from 'models/types';
import { postingContent } from 'models/posting/postingContent';
import type { Money } from 'pesa';
import type { Invoice } from './Invoice';

/** What a save could move, and the content holds. The first four are money. */
const TERMS = [
  ...['rate', 'tax', 'itemDiscountAmount', 'itemDiscountPercent'],
  ...['description', 'pricingRule'],
] as const;
export type Term = typeof TERMS[number];
const MONEY: string[] = TERMS.slice(0, 4);
const ROW = ['item', 'quantity', 'amount', ...MONEY];
/** What says that a line is still the line that was approved. */
const SAME = ['item', 'account', 'quantity', 'amount'];

export const ITEM_TABLE: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: ModelNameEnum.SalesInvoiceItem,
  [ModelNameEnum.PurchaseInvoice]: ModelNameEnum.PurchaseInvoiceItem,
};

export type Content = Record<string, unknown>;
type Line = Record<string, string | null | undefined>;

/** The used approval, or item of a batch, that an invoice posted with. */
export interface PostedWith {
  ref: string;
  /** Of a batch's item: whose signature covers it. */
  batch?: string;
  contentHash: string;
  snapshot: Content;
}

export interface MovedLine {
  /** Its place on the invoice, from 0. */
  at: number;
  item: string;
  field: Term;
  approved: string | null;
  now: string | null;
}
export interface MovedInvoice {
  postedWith: PostedWith;
  lines: MovedLine[];
  /** Coupon codes, where they differ. */
  coupons?: { approved: string[]; now: string[] };
  /** Whether a return would take a wrong price, discount or tax. */
  money: boolean;
}

const number = (v: unknown) => {
  const text = String(v ?? '');
  return text.includes('.') ? text.replace(/\.?0+$/, '') : text;
};

/**
 * The posted invoices whose lines aren't as approved, by their stored rows and
 * no more, for a list: every one of them is then read as a document.
 */
export async function movedLinesSeen(
  fyo: Fyo
): Promise<{ schemaName: string; name: string }[]> {
  const fields = ['referenceType', 'referenceName', 'snapshot', 'consumedAt'];
  const approvals = [
    ...((await fyo.db.getAllRaw('AgentApproval', {
      fields: [...fields, 'action'],
      filters: { status: 'approved' },
    })) as Record<string, string | null>[]),
    ...((await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields,
    })) as Record<string, string | null>[]),
  ].filter((a) => a.consumedAt && (a.action ?? 'submit') === 'submit');
  const out: { schemaName: string; name: string }[] = [];
  for (const schemaName of Object.keys(ITEM_TABLE)) {
    const posted = (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      filters: { submitted: true, cancelled: false },
      orderBy: ['date', 'name'],
    })) as { name: string }[];
    const rows = (await fyo.db.getAllRaw(ITEM_TABLE[schemaName], {
      fields: ['parent', 'idx', ...ROW],
    })) as Record<string, unknown>[];
    const of = new Map<string, Record<string, unknown>[]>();
    for (const row of rows) {
      const parent = String(row.parent);
      of.get(parent)?.push(row) ?? of.set(parent, [row]);
    }
    const its = new Map(
      approvals
        .filter((a) => a.referenceType === schemaName)
        .map((a) => [a.referenceName, a.snapshot])
    );
    for (const { name } of posted) {
      const snapshot = its.get(name);
      if (!snapshot) continue;
      const lines = linesOf(JSON.parse(snapshot) as Content);
      const now = (of.get(name) ?? []).sort(
        (a, b) => Number(a.idx) - Number(b.idx)
      );
      if (
        lines.length !== now.length ||
        lines.some((line, i) =>
          ROW.some((f) => f in line && number(line[f]) !== number(now[i][f]))
        )
      )
        out.push({ schemaName, name });
    }
  }
  return out;
}

/** Null where none was used, or more than one says that it was. */
export async function postedWith(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<PostedWith | null> {
  const of = { referenceType: schemaName, referenceName: name };
  const fields = ['name', 'contentHash', 'snapshot', 'consumedAt'];
  const single = (await fyo.db.getAllRaw('AgentApproval', {
    fields: [...fields, 'action'],
    filters: { ...of, status: 'approved' },
  })) as Record<string, string | null>[];
  const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: [...fields, 'batch'],
    filters: of,
  })) as Record<string, string | null>[];
  const used = [
    // One from before cancellations were approved has no action.
    ...single.filter((a) => (a.action ?? 'submit') === 'submit'),
    ...items,
  ].filter((a) => a.consumedAt);
  if (used.length !== 1) return null;
  const [{ name: ref, batch, contentHash, snapshot }] = used;
  try {
    return {
      ref: ref!,
      ...(batch ? { batch } : {}),
      contentHash: contentHash!,
      snapshot: JSON.parse(snapshot!) as Content,
    };
  } catch {
    return null;
  }
}

const linesOf = (content: Content) => (content.items ?? []) as Line[];
const codesOf = (content: Content) => (content.coupons ?? []) as string[];

/**
 * What differs between the lines as approved and as they are stored; null
 * where nothing does; 'unlike' where they aren't the same lines any more, so
 * that no field can be compared.
 */
export function movedSince(
  approved: Content,
  now: Content
): Omit<MovedInvoice, 'postedWith'> | 'unlike' | null {
  const [were, are] = [linesOf(approved), linesOf(now)];
  if (
    were.length !== are.length ||
    were.some((w, i) =>
      SAME.some((f) => (w[f] ?? null) !== (are[i][f] ?? null))
    )
  )
    return 'unlike';
  const lines = were.flatMap((w, at) =>
    // An older content doesn't hold every field.
    TERMS.filter(
      (field) => field in w && (w[field] ?? null) !== (are[at][field] ?? null)
    ).map((field) => ({
      at,
      item: w.item ?? '',
      field,
      approved: w[field] ?? null,
      now: are[at][field] ?? null,
    }))
  );
  const [codes, codesNow] = [codesOf(approved), codesOf(now)];
  const coupons =
    'coupons' in approved && codes.join('\n') !== codesNow.join('\n')
      ? { approved: codes, now: codesNow }
      : undefined;
  if (!lines.length && !coupons) return null;
  return {
    lines,
    ...(coupons ? { coupons } : {}),
    money: lines.some(({ field }) => MONEY.includes(field)),
  };
}

/** A return's stored row, with what says which line of the invoice it takes. */
export type StoredTerms = Record<
  | 'item'
  | 'account'
  | 'rate'
  | 'tax'
  | 'itemDiscountAmount'
  | 'itemDiscountPercent',
  unknown
>;

/**
 * Whether a stored return's row has the terms of a line as approved, and not
 * those a changed line has now: putting the lines back leaves it a line.
 */
export function takesAsApproved(moved: MovedInvoice, row: StoredTerms) {
  const { snapshot } = moved.postedWith;
  const same = (line: Line, now?: Map<string, string | null>) =>
    line.item === row.item &&
    (line.account ?? '') === (row.account ?? '') &&
    TERMS.slice(0, 4).every((field) => {
      const says = now?.has(field) ? now.get(field) : line[field];
      const has = row[field as keyof StoredTerms];
      return field === 'tax'
        ? (says ?? '') === (has ?? '')
        : Number(says ?? 0) === Number(has ?? 0);
    });
  const lines = linesOf(snapshot);
  // Older contents don't hold every one of them.
  if (lines.some((line) => TERMS.slice(0, 4).some((f) => !(f in line))))
    return false;
  // It can't be told which of the two counts.
  if (!isZero(row.itemDiscountAmount) && !isZero(row.itemDiscountPercent))
    return false;
  const now = new Map<number, Map<string, string | null>>();
  for (const m of moved.lines) {
    if (!MONEY.includes(m.field)) continue;
    const its = now.get(m.at) ?? new Map<string, string | null>();
    now.set(m.at, its.set(m.field, m.now));
  }
  return (
    lines.some((line) => same(line)) &&
    ![...now].some(([at, fields]) => same(lines[at], fields))
  );
}

export async function movedInvoice(
  invoice: Invoice
): Promise<MovedInvoice | 'unlike' | 'no approval' | null> {
  const its = await postedWith(invoice.fyo, invoice.schemaName, invoice.name!);
  if (!its) return 'no approval';
  const moved = movedSince(its.snapshot, postingContent(invoice) as Content);
  return moved && moved !== 'unlike' ? { postedWith: its, ...moved } : moved;
}

/** The kind of the AuditRecord of an invoice whose lines were put back. */
export const LINES_PUT_BACK = 'InvoiceLinesPutBack';

const isZero = (v: unknown) => !Number(v ?? 0);

/**
 * Whether a price times a quantity is the amount, but for what rounding it to
 * the minor unit moves. Not both rounded: that differs from the amount where
 * a version before had rounded it to more decimals first.
 */
export const comesTo = (
  invoice: Invoice,
  rate: Money,
  units: number,
  amount: Money
) => rate.mul(units).sub(amount).abs().mul(2).lte(invoice.minorUnit);

/** Whether each approved price, times the quantity, is the amount that posted. */
export function pricesFit(invoice: Invoice, approved: Content): boolean {
  const { fyo } = invoice;
  return linesOf(approved).every((line, i) => {
    const { quantity, amount } = invoice.items![i];
    return comesTo(
      invoice,
      fyo.pesa(line.rate ?? 0),
      Number(quantity ?? 0),
      amount ?? fyo.pesa(0)
    );
  });
}

/**
 * For each line, whether its discount is an amount off each unit or a
 * percentage: the approved content has both figures, not which one counts.
 * Only what gives the total that the invoice posted, and only if nothing else
 * does. Null otherwise.
 */
export async function discountKinds(
  invoice: Invoice,
  approved: Content
): Promise<boolean[] | null> {
  const lines = linesOf(approved);
  const both = lines.flatMap((l, i) =>
    isZero(l.itemDiscountAmount) || isZero(l.itemDiscountPercent) ? [] : [i]
  );
  if (both.length > 6) return null;
  const posted = await invoice.goodsTotal();
  const all = Array.from({ length: 2 ** both.length }, (_, n) =>
    lines.map((l, i) =>
      both.includes(i)
        ? !!(n & (2 ** both.indexOf(i)))
        : !isZero(l.itemDiscountAmount)
    )
  );
  const fits: boolean[][] = [];
  for (const kinds of all)
    if ((await totalWith(invoice, lines, kinds, true)).eq(posted))
      fits.push(kinds);
  if (fits.length) return fits.length === 1 ? fits[0] : null;
  // Posted with discounts switched off: none counts, whichever it is.
  const none = (await totalWith(invoice, lines, all[0], false)).eq(posted);
  return none && all.length === 1 ? all[0] : null;
}

/** The invoice's goods, less discounts and with tax, at the approved terms. */
async function totalWith(
  invoice: Invoice,
  lines: Line[],
  kinds: boolean[],
  withDiscounts: boolean,
  /** Only so many of each line, by its place; all of them else. */
  units?: Map<number, number>
): Promise<Money> {
  const { fyo } = invoice;
  const data = invoice.getValidDict(true, true);
  for (const field of ['name', 'submitted', 'cancelled']) delete data[field];
  const all = (data.items as DocValueMap[]).map((row, i) => ({
    ...row,
    ...(units
      ? {
          quantity: units.get(i) ?? 0,
          amount: fyo.pesa(lines[i].rate ?? 0).mul(units.get(i) ?? 0),
        }
      : {}),
    rate: fyo.pesa(lines[i].rate ?? 0),
    tax: lines[i].tax ?? null,
    itemDiscountAmount: fyo.pesa(lines[i].itemDiscountAmount ?? 0),
    itemDiscountPercent: Number(lines[i].itemDiscountPercent ?? 0),
    setItemDiscountAmount: kinds[i],
  }));
  data.items = units ? all.filter((_, i) => units.get(i)) : all;
  // Never saved, and no formula runs on it: its lines' amounts are the posted.
  const copy = fyo.doc.getNewDoc(invoice.schemaName, data, false) as Invoice;
  copy._postedDiscounting = withDiscounts;
  return await copy.goodsTotal();
}

/**
 * What so many units of an invoice's lines cost, discounts and tax included,
 * by its approval. Null where that can't be told for a part of it, or, without
 * `alsoPutBack`, where its lines are as approved.
 */
export async function approvedTotalOf(
  invoice: Invoice,
  units: Map<number, number>,
  alsoPutBack = false
): Promise<Money | null> {
  const moved = await movedInvoice(invoice);
  if (typeof moved === 'string' || (!moved && !alsoPutBack)) return null;
  const its =
    moved?.postedWith ??
    (await postedWith(invoice.fyo, invoice.schemaName, invoice.name!));
  if (!its) return null;
  // An amount off the whole invoice, or points, are shared over its lines.
  if (
    invoice.redeemLoyaltyPoints ||
    (invoice.setDiscountAmount && !isZero(invoice.discountAmount?.float))
  )
    return null;
  const { snapshot } = its;
  if (!pricesFit(invoice, snapshot)) return null;
  const kinds = await discountKinds(invoice, snapshot);
  const lines = linesOf(snapshot);
  if (
    !kinds ||
    !(await totalWith(invoice, lines, kinds, true)).eq(
      await invoice.goodsTotal()
    )
  )
    return null;
  return totalWith(invoice, lines, kinds, true, units);
}

/** The fields to write, row by row, and the rule rows and coupons. */
export function approvedRows(
  invoice: Invoice,
  moved: MovedInvoice,
  kinds: boolean[]
) {
  const { fyo } = invoice;
  const lines = linesOf(moved.postedWith.snapshot);
  const value = (field: Term, approved: string | null) =>
    field === 'rate' || field === 'itemDiscountAmount'
      ? fyo.pesa(approved ?? 0)
      : field === 'itemDiscountPercent'
      ? Number(approved ?? 0)
      : approved;
  const items = new Map<string, DocValueMap>();
  for (const { at, field, approved } of moved.lines) {
    if (field === 'pricingRule') continue;
    const name = invoice.items![at].name!;
    items.set(name, {
      ...(items.get(name) ?? { name }),
      [field]: value(field, approved),
    });
  }
  for (const [at, row] of invoice.items!.entries())
    if (
      !!row.setItemDiscountAmount !== kinds[at] &&
      !(
        isZero(lines[at].itemDiscountAmount) &&
        isZero(lines[at].itemDiscountPercent)
      )
    )
      items.set(row.name!, {
        ...(items.get(row.name!) ?? { name: row.name! }),
        setItemDiscountAmount: kinds[at],
      });
  const rules = new Map(
    lines.flatMap((l) =>
      l.pricingRule && l.item ? [[l.item, l.pricingRule] as const] : []
    )
  );
  return {
    items: [...items.values()],
    ...(moved.lines.some(({ field }) => field === 'pricingRule')
      ? {
          pricingRuleDetail: [...rules].map(
            ([referenceItem, referenceName]) => ({
              referenceItem,
              referenceName,
            })
          ),
        }
      : {}),
    ...(moved.coupons
      ? { coupons: moved.coupons.approved.map((coupons) => ({ coupons })) }
      : {}),
  };
}

/**
 * When the owner last put this invoice's lines back, and the returns that had
 * posted, or been paid at the till, by then: they may have given back what the
 * moved lines said.
 */
export async function putBackBefore(
  invoice: Invoice
): Promise<{ notes: Set<string>; at: Date | null }> {
  const records = (await invoice.fyo.db.getAllRaw(ModelNameEnum.AuditRecord, {
    fields: ['after', 'created'],
    filters: {
      kind: LINES_PUT_BACK,
      targetType: invoice.schemaName,
      targetName: invoice.name!,
    },
    orderBy: 'created',
    order: 'desc',
  })) as { after: string; created: string }[];
  return {
    notes: new Set(
      records.flatMap(
        ({ after }) => (JSON.parse(after) as { notes?: string[] }).notes ?? []
      )
    ),
    at: records.length ? new Date(records[0].created) : null,
  };
}

/**
 * Writes the approved lines to the rows of a posted invoice, and nothing else:
 * not through its save, which would check an old invoice by today's rules and
 * write all of it. The caller proves the result, in the same transaction.
 */
export async function writeApprovedLines(
  invoice: Invoice,
  rows: ReturnType<typeof approvedRows>
) {
  const { fyo, schemaName } = invoice;
  const { items, ...tables } = rows;
  for (const row of items) await fyo.db.update(ITEM_TABLE[schemaName], row);
  // A copy held elsewhere can't write the moved lines again: it is older.
  await fyo.db.update(schemaName, {
    name: invoice.name!,
    modified: new Date(),
    ...tables,
  });
  fyo.doc.removeFromCache(schemaName, invoice.name!);
}
