/**
 * Pacioli (#42 P2, lead core2-task r65/r68): the rules for a line's cost
 * centre and project.
 *
 * - **On a line** (checked at a draft's save and at submit, never when a
 *   posted document is saved again, so retiring a centre leaves posted
 *   books alone): a disabled or group cost centre, or a closed or disabled
 *   project, is refused, naming the line. On an invoice or journal line
 *   whose account isn't an income or expense account they are refused
 *   too: only income and expense rows carry them (LedgerPosting drops them
 *   anywhere else). A stock line's dimensions go to the income or expense
 *   rows it posts (a shipment's cost of sales, a stock movement's
 *   adjustment) and to nothing else.
 * - **Defaults** (lead decision 3): the line's own, else its item's
 *   `defaultCostCenter`, else its account's, filled into the line when it
 *   is saved or submitted (so what posts is what an approval signs; a
 *   default that arrives after an approval makes it stale); only an
 *   enabled leaf centre, and only on an income or expense account; never
 *   on a posted document (its stored row: isPostedInDb) or a return, nor
 *   on a shipment line made from an invoice, which keeps its invoice
 *   line's centre, none included (lead core-task r71b). The project comes
 *   from the line only. A defaulted centre can't be cleared
 *   on a line (the formula fills it again): the default is the company's
 *   rule, so to leave such lines unassigned, change the item's or
 *   account's default (lead r72, intended for v1).
 * - **Deleting** a cost centre or project in use is refused in words,
 *   naming what uses it, before SQLite's FOREIGN KEY error; `disabled` is
 *   how to retire one (#52's assertNoShippingBill pattern).
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import { ValidationError } from 'fyo/utils/errors';
import { ModelNameEnum } from 'models/types';
import {
  componentRequiredSentence,
  fundContext,
  spendsWithoutComponent,
} from 'models/fund/reserve';

/**
 * A refused cost centre or project. A line's refusal (#42, lead r75) also
 * names it structurally, so a tool maps it to `items[1].costCenter`
 * without reading the words: `table` (`items` or `accounts`), `line` (the
 * row's 0-based index in it) and `field` (`costCenter` or `project`). A
 * delete refusal (DIMENSION_IN_USE) has none of them.
 */
export class DimensionError extends ValidationError {
  code: string;
  table?: 'items' | 'accounts';
  line?: number;
  field?: 'costCenter' | 'project';
  constructor(
    code: string,
    message: string,
    at?: {
      table: 'items' | 'accounts';
      line: number;
      field: 'costCenter' | 'project';
    }
  ) {
    super(message);
    this.name = 'DimensionError';
    this.code = code;
    if (at) {
      this.table = at.table;
      this.line = at.line;
      this.field = at.field;
    }
  }
}

type Raw = Record<string, unknown>;

/** The line tables that carry dimensions, by parent schema. */
export const DIMENSION_LINES: Record<string, string> = {
  [ModelNameEnum.SalesInvoice]: 'SalesInvoiceItem',
  [ModelNameEnum.PurchaseInvoice]: 'PurchaseInvoiceItem',
  [ModelNameEnum.JournalEntry]: 'JournalEntryAccount',
  [ModelNameEnum.Shipment]: 'ShipmentItem',
  [ModelNameEnum.PurchaseReceipt]: 'PurchaseReceiptItem',
  [ModelNameEnum.StockMovement]: 'StockMovementItem',
  [ModelNameEnum.SalesOrder]: 'SalesOrderItem',
  [ModelNameEnum.PurchaseOrder]: 'PurchaseOrderItem',
  [ModelNameEnum.SalesQuote]: 'SalesQuoteItem',
};

/**
 * Documents that never post (orders, quotes; #42, lead core2-task r86):
 * their lines are checked at save as a posting document's are, but a line
 * stored before with the same cost centre and project isn't judged again,
 * so one saved on a centre since made a group or disabled still opens,
 * confirms, closes and cancels.
 */
const NEVER_POSTS = new Set<string>([
  ModelNameEnum.SalesOrder,
  ModelNameEnum.PurchaseOrder,
  ModelNameEnum.SalesQuote,
]);

const PROFIT_AND_LOSS = new Set(['Income', 'Expense']);

export async function isProfitAndLoss(
  fyo: Fyo,
  account: string | null | undefined
): Promise<boolean> {
  if (!account) {
    return false;
  }
  const rootType = (await fyo.getValue(
    ModelNameEnum.Account,
    account,
    'rootType'
  )) as string | undefined;
  return PROFIT_AND_LOSS.has(String(rootType ?? ''));
}

async function usableCentre(fyo: Fyo, name: unknown): Promise<string | null> {
  if (!name) {
    return null;
  }
  const row = (
    (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
      fields: ['isGroup', 'disabled'],
      filters: { name: String(name) },
    })) as Raw[]
  )[0];
  return row && !Number(row.isGroup) && !Number(row.disabled)
    ? String(name)
    : null;
}

/**
 * The cost centre a line takes when it names none: its item's default,
 * else its account's; only an enabled leaf centre, and none unless the
 * account (when the line has one) is an income or expense account.
 */
export async function defaultCostCenterFor(
  fyo: Fyo,
  line: { item?: string | null; account?: string | null; hasAccount: boolean }
): Promise<string | null> {
  if (line.hasAccount && !(await isProfitAndLoss(fyo, line.account))) {
    return null;
  }
  if (line.item) {
    const fromItem = await usableCentre(
      fyo,
      await fyo.getValue(ModelNameEnum.Item, line.item, 'defaultCostCenter')
    );
    if (fromItem) {
      return fromItem;
    }
  }
  if (line.account) {
    return await usableCentre(
      fyo,
      await fyo.getValue(
        ModelNameEnum.Account,
        line.account,
        'defaultCostCenter'
      )
    );
  }
  return null;
}

/**
 * Whether `doc` is posted in the database: its stored row, not the
 * in-memory flag. `submit()` sets the flag before the save's formulas and
 * validations run, so at a submit the flag says posted while the stored row
 * is still a draft (core-dev's core r59 reading: a default formula guarded
 * on the flag skipped a default the approval's projection had filled, so
 * the approval read stale on every submit).
 */
export async function isPostedInDb(doc?: Doc): Promise<boolean> {
  if (!doc || doc.notInserted || !doc.name) {
    return false;
  }
  // #42 (lead r80, agent-dev's r114, verifier-2's r90): a document that
  // can't be submitted (an order) is never posted, and has no `submitted`
  // column to read.
  if (!doc.schema?.isSubmittable) {
    return false;
  }
  const stored = (
    (await doc.fyo.db.getAllRaw(doc.schemaName, {
      fields: ['submitted'],
      filters: { name: doc.name },
    })) as Raw[]
  )[0];
  return !!Number(stored?.submitted ?? 0);
}

/** Whether `doc` is a draft being saved or is being submitted now. */
export async function isDraftOrSubmitting(doc: Doc): Promise<boolean> {
  return !(await isPostedInDb(doc));
}

/** A line's item, cost centre and project, as one key. */
function lineKey(item: unknown, costCenter: unknown, project: unknown) {
  const part = (v: unknown) => (typeof v === 'string' && v ? v : '');
  return [part(item), part(costCenter), part(project)].join('\u0000');
}

/** The invoice a shipment or receipt can be made from (lead r72). */
const INVOICE_OF_TRANSFER: Record<string, string> = {
  [ModelNameEnum.Shipment]: ModelNameEnum.SalesInvoice,
  [ModelNameEnum.PurchaseReceipt]: ModelNameEnum.PurchaseInvoice,
};

/**
 * The keys (lineKey) of the lines of the posted document `doc` carries out
 * or reverses, read raw; null when there is none:
 * - a return's `returnAgainst` (a credit or debit note's invoice, a goods
 *   return's shipment or receipt);
 * - a shipment's or receipt's `backReference`, the invoice it was made
 *   from, when that invoice is posted (lead core-task r72: the invoice
 *   decides; stockLinkChecks refuses a line on any other key).
 */
async function sourceLineKeys(
  doc: Doc,
  table: 'items' | 'accounts'
): Promise<Set<string> | null> {
  let sourceTable: string | undefined;
  let source: unknown = doc.returnAgainst;
  if (typeof source === 'string' && source) {
    const field = doc.schema.fields.find((f) => f.fieldname === table) as
      | { target?: string }
      | undefined;
    sourceTable = field?.target;
  } else {
    const invoiceType = INVOICE_OF_TRANSFER[doc.schemaName];
    source = doc.backReference;
    if (!invoiceType || typeof source !== 'string' || !source) {
      return null;
    }
    const invoice = (
      (await doc.fyo.db.getAllRaw(invoiceType, {
        fields: ['submitted', 'cancelled'],
        filters: { name: source },
      })) as Raw[]
    )[0];
    if (!invoice || !Number(invoice.submitted) || Number(invoice.cancelled)) {
      return null;
    }
    sourceTable = `${invoiceType}Item`;
  }
  if (!sourceTable) {
    return null;
  }
  const rows = (await doc.fyo.db.getAllRaw(sourceTable, {
    fields: ['item', 'costCenter', 'project'],
    filters: { parent: source as string },
  })) as Raw[];
  return new Set(rows.map((r) => lineKey(r.item, r.costCenter, r.project)));
}

/**
 * An order's or quote's stored lines, by row name: their cost centre and
 * project (lineKey with no item); null for any other document or one not
 * yet stored.
 */
async function storedLineKeys(doc: Doc): Promise<Map<string, string> | null> {
  const table = DIMENSION_LINES[doc.schemaName];
  if (!NEVER_POSTS.has(doc.schemaName) || !table || doc.notInserted) {
    return null;
  }
  const rows = (await doc.fyo.db.getAllRaw(table, {
    fields: ['name', 'costCenter', 'project'],
    filters: { parent: doc.name! },
  })) as Raw[];
  return new Map(
    rows.map((r) => [String(r.name), lineKey(null, r.costCenter, r.project)])
  );
}

/**
 * Refuses a line's unknown, disabled or group cost centre, unknown, closed
 * or disabled project, or (on an invoice or journal line) a dimension on an
 * account that isn't an income or expense account, naming the line. Only
 * for a draft being saved or a document being submitted; an order or quote
 * at every save, its stored lines unchanged since left alone (NEVER_POSTS).
 *
 * A return's line that reverses a line of its source (#42, lead core-task
 * r70: the document in `returnAgainst` has a line with the same item, cost
 * centre and project) isn't refused for a centre disabled or a project
 * closed or disabled since: the return reverses what posted, and retiring a
 * centre leaves posted books alone, as at a cancel. So too a shipment's or
 * receipt's line on the key of a line of the posted invoice it was made
 * from (`backReference`; lead core-task r72): the invoice decides, and its
 * cost of sales follows the sale's centre. Their group and balance-sheet
 * checks stay (a line copied from a posted one passes them).
 */
export async function assertLineDimensions(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  const table: 'items' | 'accounts' =
    doc.schemaName === ModelNameEnum.JournalEntry ? 'accounts' : 'items';
  const rows = ((doc as unknown as Record<string, unknown>)[table] ??
    []) as Doc[];
  // #104 P2 (core-dev-2): on the homeowners' association pack, spending
  // from the reserve names its component (a project): COMPONENT_REQUIRED.
  // The year-end close moves each account's balance, not a spending, so
  // it names none.
  if (
    (doc.schemaName === ModelNameEnum.JournalEntry ||
      doc.schemaName === ModelNameEnum.PurchaseInvoice) &&
    doc.entryType !== 'Closing Entry' &&
    rows.length &&
    (await isDraftOrSubmitting(doc))
  ) {
    const ctx = await fundContext(fyo);
    const miss = ctx
      ? spendsWithoutComponent(
          ctx,
          rows.map((r) => ({ account: r.account, project: r.project }))
        )
      : null;
    if (miss) {
      throw new DimensionError(
        'COMPONENT_REQUIRED',
        componentRequiredSentence(miss.line, miss.account, miss.fund),
        { table, line: miss.line, field: 'project' }
      );
    }
  }
  if (!rows.some((r) => r.costCenter || r.project)) {
    return;
  }
  if (!(await isDraftOrSubmitting(doc))) {
    return;
  }
  const byAccount =
    doc.schemaName === ModelNameEnum.JournalEntry ||
    doc.schemaName === ModelNameEnum.SalesInvoice ||
    doc.schemaName === ModelNameEnum.PurchaseInvoice;
  const sourceKeys = await sourceLineKeys(doc, table);
  const stored = await storedLineKeys(doc);
  for (const [i, row] of rows.entries()) {
    const costCenter = (row.costCenter as string | null) || null;
    const project = (row.project as string | null) || null;
    if (!costCenter && !project) {
      continue;
    }
    if (
      row.name &&
      stored?.get(row.name) === lineKey(null, costCenter, project)
    ) {
      continue;
    }
    const label = `${doc.schemaName} ${doc.name ?? ''}, line ${i + 1} (${String(
      row.item ?? row.account ?? ''
    )})`.replace(' ,', ',');
    const onSourceKey = !!sourceKeys?.has(
      lineKey(row.item, costCenter, project)
    );
    if (costCenter) {
      const c = (
        (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
          fields: ['isGroup', 'disabled'],
          filters: { name: costCenter },
        })) as Raw[]
      )[0];
      if (!c) {
        throw new DimensionError(
          'COST_CENTER_UNKNOWN',
          `${label}: cost centre ${costCenter} doesn't exist.`,
          { table, line: i, field: 'costCenter' }
        );
      }
      if (Number(c.isGroup)) {
        throw new DimensionError(
          'COST_CENTER_GROUP',
          `${label}: cost centre ${costCenter} is a group; a line takes a cost centre under it.`,
          { table, line: i, field: 'costCenter' }
        );
      }
      if (Number(c.disabled) && !onSourceKey) {
        throw new DimensionError(
          'COST_CENTER_DISABLED',
          `${label}: cost centre ${costCenter} is disabled.`,
          { table, line: i, field: 'costCenter' }
        );
      }
    }
    if (project) {
      const p = (
        (await fyo.db.getAllRaw(ModelNameEnum.Project, {
          fields: ['status', 'disabled'],
          filters: { name: project },
        })) as Raw[]
      )[0];
      if (!p) {
        throw new DimensionError(
          'PROJECT_UNKNOWN',
          `${label}: project ${project} doesn't exist.`,
          { table, line: i, field: 'project' }
        );
      }
      if (Number(p.disabled) && !onSourceKey) {
        throw new DimensionError(
          'PROJECT_DISABLED',
          `${label}: project ${project} is disabled.`,
          { table, line: i, field: 'project' }
        );
      }
      if (p.status === 'closed' && !onSourceKey) {
        throw new DimensionError(
          'PROJECT_CLOSED',
          `${label}: project ${project} is closed.`,
          { table, line: i, field: 'project' }
        );
      }
    }
    if (byAccount && !(await isProfitAndLoss(fyo, row.account as string))) {
      throw new DimensionError(
        'DIMENSION_ON_BALANCE_SHEET',
        `${label}: ${String(
          row.account ?? 'its account'
        )} isn't an income or expense account; a cost centre or project goes on income and expense lines only.`,
        // The cost centre when the line has one, else its project.
        { table, line: i, field: costCenter ? 'costCenter' : 'project' }
      );
    }
  }
}

/**
 * Refuses (DIMENSION_IN_USE) deleting a cost centre or project that
 * anything uses, naming each use, before the database would refuse it
 * (FOREIGN KEY constraint failed). Read-only.
 */
export async function assertDimensionNotInUse(doc: Doc): Promise<void> {
  const fyo = doc.fyo;
  const name = doc.name;
  const centre = doc.schemaName === ModelNameEnum.CostCenter;
  if (!name || (!centre && doc.schemaName !== ModelNameEnum.Project)) {
    return;
  }
  const field = centre ? 'costCenter' : 'project';
  const { documents, ledgerRows: rows } = await lineUses(fyo, field, name);
  const uses = [...documents];
  if (rows) {
    uses.push(`${rows} ledger row${rows === 1 ? '' : 's'}`);
  }
  // #93: budget lines name a cost centre or project too (a budget posts
  // nothing, so they aren't in DIMENSION_LINES' save checks).
  const budgets = [
    ...new Set(
      (
        (await fyo.db.getAllRaw('BudgetLine', {
          fields: ['parent'],
          filters: { [field]: name },
        })) as Raw[]
      ).map((r) => String(r.parent))
    ),
  ].sort();
  for (const b of budgets) {
    uses.push(`Budget ${b}`);
  }
  if (centre) {
    for (const schema of [ModelNameEnum.Account, ModelNameEnum.Item]) {
      for (const r of (await fyo.db.getAllRaw(schema, {
        fields: ['name'],
        filters: { defaultCostCenter: name },
      })) as Raw[]) {
        uses.push(`${schema} ${String(r.name)}'s default`);
      }
    }
    for (const r of (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
      fields: ['name'],
      filters: { parentCostCenter: name },
    })) as Raw[]) {
      uses.push(`cost centre ${String(r.name)} under it`);
    }
  }
  if (uses.length) {
    const what = centre ? 'Cost centre' : 'Project';
    throw new DimensionError(
      'DIMENSION_IN_USE',
      `${what} ${name} is in use: ${uses.join(
        ', '
      )}. It can't be deleted; disable it (disabled) to retire it.`
    );
  }
}

/**
 * The lines (of every document, order and quote, any state) and the
 * ledger rows that carry a cost centre or project, as stored. Read-only.
 */
export async function lineUses(
  fyo: Fyo,
  field: 'costCenter' | 'project',
  name: string
): Promise<{ lines: number; documents: string[]; ledgerRows: number }> {
  let count = 0;
  const documents: string[] = [];
  for (const [parent, table] of Object.entries(DIMENSION_LINES)) {
    const lines = (await fyo.db.getAllRaw(table, {
      fields: ['parent'],
      filters: { [field]: name },
    })) as Raw[];
    count += lines.length;
    const parents = [...new Set(lines.map((l) => String(l.parent)))];
    if (!parents.length) {
      continue;
    }
    // An order never posts: its state is its status (draft, confirmed,
    // closed, cancelled).
    const order =
      parent === ModelNameEnum.SalesOrder ||
      parent === ModelNameEnum.PurchaseOrder;
    const docs = (await fyo.db.getAllRaw(parent, {
      fields: order ? ['name', 'status'] : ['name', 'submitted', 'cancelled'],
      filters: { name: ['in', parents] },
    })) as Raw[];
    for (const d of docs) {
      const state = order
        ? String(d.status ?? 'draft')
        : Number(d.cancelled)
        ? 'cancelled'
        : Number(d.submitted)
        ? parent === ModelNameEnum.SalesQuote
          ? 'submitted'
          : 'posted'
        : 'draft';
      documents.push(`${parent} ${String(d.name)} (${state})`);
    }
  }
  const ledgerRows = (
    await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['name'],
      filters: { [field]: name },
    })
  ).length;
  return { lines: count, documents, ledgerRows };
}

/**
 * #42 (lead core2-task r86b, core-dev's core r74 reading): an item's or
 * account's `defaultCostCenter` is an enabled leaf when it is set or
 * changed; refused in words otherwise (DEFAULT_COST_CENTER_UNKNOWN /
 * _GROUP / _DISABLED), naming the field. A default stored before and
 * unchanged isn't judged again, so an item or account whose default became
 * a group or was disabled since (lead r86 decision 3: that doesn't block
 * leaf → group) still opens and saves; such a default simply stops filling.
 */
export async function assertDefaultCostCenter(doc: Doc): Promise<void> {
  const centre = (doc.defaultCostCenter as string | null | undefined) || null;
  if (!centre) {
    return;
  }
  if (!doc.notInserted && doc.name) {
    const stored = (
      (await doc.fyo.db.getAllRaw(doc.schemaName, {
        fields: ['defaultCostCenter'],
        filters: { name: doc.name },
      })) as Raw[]
    )[0];
    if (stored && (stored.defaultCostCenter || null) === centre) {
      return;
    }
  }
  const c = (
    (await doc.fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
      fields: ['isGroup', 'disabled'],
      filters: { name: centre },
    })) as Raw[]
  )[0];
  const what = `${doc.schemaName} ${
    doc.name ?? ''
  }: its default cost centre (defaultCostCenter) ${centre}`;
  if (!c) {
    throw new DimensionError(
      'DEFAULT_COST_CENTER_UNKNOWN',
      `${what} doesn't exist.`
    );
  }
  if (Number(c.isGroup)) {
    throw new DimensionError(
      'DEFAULT_COST_CENTER_GROUP',
      `${what} is a group; a default takes a cost centre under it.`
    );
  }
  if (Number(c.disabled)) {
    throw new DimensionError(
      'DEFAULT_COST_CENTER_DISABLED',
      `${what} is disabled.`
    );
  }
}

/** A cost centre and every centre under it (#42 P3: a group rolls up). */
export async function costCenterWithDescendants(
  fyo: Fyo,
  name: string
): Promise<Set<string>> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
    fields: ['name', 'parentCostCenter'],
  })) as Raw[];
  const children = new Map<string, string[]>();
  for (const r of rows) {
    const parent = String(r.parentCostCenter ?? '');
    if (!parent) continue;
    children.set(parent, [...(children.get(parent) ?? []), String(r.name)]);
  }
  const out = new Set<string>();
  const stack = [name];
  while (stack.length) {
    const n = stack.pop()!;
    if (out.has(n)) continue;
    out.add(n);
    stack.push(...(children.get(n) ?? []));
  }
  return out;
}

/**
 * #42 P3: the test a ledger row passes for a dimension filter (undefined:
 * any; null: none set; a cost centre: it or a centre under it).
 */
export async function dimensionTest(
  fyo: Fyo,
  filter?: {
    costCenter?: string | null;
    project?: string | null;
    // #90: a row naming a donor restriction is with donor restrictions.
    netAssetClass?: 'withoutDonorRestrictions' | 'withDonorRestrictions';
  }
): Promise<
  (row: {
    costCenter?: unknown;
    project?: unknown;
    donorRestriction?: unknown;
  }) => boolean
> {
  if (!filter) {
    return () => true;
  }
  const centres =
    typeof filter.costCenter === 'string'
      ? await costCenterWithDescendants(fyo, filter.costCenter)
      : null;
  return (row) => {
    const c = (row.costCenter as string | null | undefined) || null;
    const p = (row.project as string | null | undefined) || null;
    if (filter.costCenter === null && c) return false;
    if (centres && !(c && centres.has(c))) return false;
    if (filter.project === null && p) return false;
    if (typeof filter.project === 'string' && p !== filter.project)
      return false;
    if (filter.netAssetClass) {
      const restricted = !!row.donorRestriction;
      if (restricted !== (filter.netAssetClass === 'withDonorRestrictions'))
        return false;
    }
    return true;
  };
}
