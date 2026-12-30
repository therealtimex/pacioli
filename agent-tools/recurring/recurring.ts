/**
 * #41 recurring documents (lead's OK team-a7b536fa): a template is a
 * document body (the draft tool's input, without `date` and the call
 * fields), a schedule and a name. Drafting what is due runs the document
 * type's own draft tool for each scheduled date with no run yet, dated on
 * that date, and records the run in the same transaction. Nothing posts by
 * itself: the drafts go through the normal batch approval.
 *
 * - The body is checked on save (a rolled-back draft) and on every draft, by
 *   the draft tool's own checks: a disabled or group account, a disabled
 *   item, an unknown party skips that period with the tool's code; an
 *   account the posting would write that is disabled (one the body doesn't
 *   name, e.g. an item's income account) is ACCOUNT_DISABLED too.
 * - A template in a foreign currency is refused at save (lead point 3).
 * - A period with a run (drafted or skipped) is never drafted again by
 *   draft_due_recurring; redraft_recurring_period redoes one, audited. Issue
 *   258: except one skipped with VAT_CUT_ENDED, which stays due (staysDue).
 */
import { Fyo } from 'fyo';
import { Doc } from 'fyo/model/doc';
import { IMPORT_VAT_ON_SUPPLIER } from 'models/baseModels/Tax/importVat';
import { getPeriodLock } from 'models/closing/periodLock';
import { withDbTransaction } from 'models/dbTransaction';
import { parseCalendarDate, toCalendarDate } from 'utils/dates';
import { FILE_BUSY } from 'utils/sqlError';
import { disabledPostingAccounts } from 'models/posting/disabledAccounts';
import { withoutDeliveredOn } from 'models/regionalModels/vn/vatCut';
import {
  AgentToolError,
  FieldIssue,
  toAgentToolError,
  validationError,
} from '../errors';
import { latestAnswers, periodKey } from '../controls/recurringAnswers';
import { vatNotDeclaredNote } from '../fuelVat';
import { loadRaw } from '../helpers';
import { disabledAccountMessage } from '../imports/accounts';
import { accountsToCopy } from '../lineAccount';
import { billedTwiceNote } from '../billedTwice';
import { moneyToString } from '../money';
import { CallHandle } from '../store';
import {
  createDraftPurchaseInvoice,
  createDraftSalesInvoice,
  invoiceAsDrafted,
} from '../tools/invoices';
import { createDraftJournalEntryTool } from '../tools/journal';
import type { TypedAmount } from '../spec';
import { ToolContext, WriteTool } from '../types';
import { VAT_CUT_ENDED, recurringCutRefusal, vatCutNote } from '../vatCut';
import { vatInCostNote } from '../vatInCost';
import { vatNotDeductedNote } from '../vatNotDeducted';
import { vatOnDirectSaleNote } from '../vatOnDirectSale';
import {
  describeSchedule,
  Frequency,
  isScheduled,
  nextAfter,
  periodsThrough,
  Schedule,
  storedSchedule,
} from './schedule';
import { RECURRING_TEMPLATE, wasAnothersNote } from './templateThen';

export { RECURRING_TEMPLATE };
export const RECURRING_RUN = 'RecurringRun';
export const DOCUMENT_TYPES = [
  'SalesInvoice',
  'PurchaseInvoice',
  'JournalEntry',
] as const;
export type RecurringType = typeof DOCUMENT_TYPES[number];
/** At most this many periods per template per call (lead point 4). */
export const MAX_PER_CALL = 12;

/** The draft tools' disabled-account refusal, without the account's name. */
const DISABLED_MARK = disabledAccountMessage('\u0000')
  .split('\u0000')[1]
  .split(';')[0];

export const FOREIGN_REFUSAL =
  "recurring documents in a foreign currency aren't supported yet; each needs the day's exchange rate";

const TOOLS: Record<RecurringType, WriteTool> = {
  SalesInvoice: createDraftSalesInvoice,
  PurchaseInvoice: createDraftPurchaseInvoice,
  JournalEntry: createDraftJournalEntryTool,
};

/** Body fields a recurring document can't carry (one-off, or a rate). */
const NOT_RECURRING: Record<RecurringType, Record<string, string>> = {
  SalesInvoice: {
    date: 'each document is dated on its period',
    exchangeRate: FOREIGN_REFUSAL,
    vndRate: FOREIGN_REFUSAL,
    coupons: 'a coupon is used once; not on a recurring document',
    redeemLoyaltyPoints:
      'points are redeemed once; not on a recurring document',
    // Issue 258: one stated day would keep 8 % for every period to come.
    deliveredOn: "a delivery day is one document's; not on a recurring one",
  },
  PurchaseInvoice: {
    date: 'each document is dated on its period',
    invoiceDate: 'each document is dated on its period',
    exchangeRate: FOREIGN_REFUSAL,
    vndRate: FOREIGN_REFUSAL,
  },
  JournalEntry: {
    date: 'each document is dated on its period',
  },
};
const NOT_RECURRING_LINE: Record<string, string> = {
  foreignDebit: FOREIGN_REFUSAL,
  foreignCredit: FOREIGN_REFUSAL,
  exchangeRate: FOREIGN_REFUSAL,
  fxAdjustment: FOREIGN_REFUSAL,
  against:
    'a line settling a named invoice is a one-off; not on a recurring entry',
};
const CALL_FIELDS = ['idempotencyKey', 'agentId', 'reason'];

class RollBack extends Error {}

export interface Template extends Schedule {
  name: string;
  documentType: RecurringType;
  body: Record<string, unknown>;
  disabled: boolean;
  agentId: string | null;
  runs: Run[];
}

export interface Run {
  period: string;
  outcome: 'drafted' | 'skipped';
  schemaName: string | null;
  document: string | null;
  code: string | null;
  reason: string | null;
  by: string | null;
  at: string | null;
}

const str = (v: unknown) => (v == null || v === '' ? null : String(v));
const dateOf = (v: unknown): string | null =>
  toCalendarDate(v as Date | string | null);
const num = (v: unknown): number | null =>
  v === null || v === undefined || v === '' ? null : Number(v);

/** A stored template, or null. */
export async function loadTemplate(
  fyo: Fyo,
  name: string
): Promise<Template | null> {
  if (!(await fyo.db.exists(RECURRING_TEMPLATE, name))) return null;
  const row = (await fyo.db.get(RECURRING_TEMPLATE, name)) as Record<
    string,
    unknown
  >;
  const runs = (
    (await fyo.db.getAllRaw(RECURRING_RUN, {
      fields: [
        'period',
        'outcome',
        'referenceType',
        'document',
        'code',
        'reason',
        'by',
        'at',
        'idx',
      ],
      filters: { parent: name, parentSchemaName: RECURRING_TEMPLATE },
      orderBy: 'idx',
      order: 'asc',
    })) as Record<string, unknown>[]
  ).map((r) => ({
    period: dateOf(r.period) ?? '',
    outcome: r.outcome as Run['outcome'],
    schemaName: str(r.referenceType),
    document: str(r.document),
    code: str(r.code),
    reason: str(r.reason),
    by: str(r.by),
    at: r.at ? new Date(String(r.at)).toISOString() : null,
  }));
  return {
    name,
    documentType: row.documentType as RecurringType,
    body: JSON.parse(String(row.body ?? '{}')) as Record<string, unknown>,
    ...storedSchedule(row),
    disabled: Boolean(Number(row.disabled)),
    agentId: str(row.agentId),
    runs,
  };
}

/** Body fields a recurring document can't carry, as issues. */
export function bodyIssues(
  type: RecurringType,
  body: Record<string, unknown>
): FieldIssue[] {
  const issues: FieldIssue[] = [];
  for (const f of CALL_FIELDS)
    if (f in body)
      issues.push({
        field: `body.${f}`,
        message: 'not part of a body: each draft gets its own',
      });
  for (const [f, why] of Object.entries(NOT_RECURRING[type]))
    if (body[f] !== undefined && body[f] !== null)
      issues.push({ field: `body.${f}`, message: why });
  if (type === 'JournalEntry' && Array.isArray(body.lines)) {
    (body.lines as Record<string, unknown>[]).forEach((l, i) => {
      for (const [f, why] of Object.entries(NOT_RECURRING_LINE))
        if (l && typeof l === 'object' && l[f] !== undefined && l[f] !== null)
          issues.push({ field: `body.lines[${i}].${f}`, message: why });
    });
  }
  return issues;
}

const stubCall = (key: string): CallHandle =>
  ({
    key,
    reference: null,
    attach: () => Promise.resolve(),
    detach: () => Promise.resolve(),
    checkpointed: null,
    checkpoint: () => Promise.resolve(),
    clearCheckpoint: () => Promise.resolve(),
  } as unknown as CallHandle);

/**
 * Issue 471: the amounts of a template's body, whichever tool it is for (each
 * leaves out what isn't its own), and of all bodies each once.
 */
export function bodyAmounts(value: unknown, path: string, out: TypedAmount[]) {
  const seen = new Set<string>();
  for (const tool of Object.values(TOOLS)) {
    const its: TypedAmount[] = [];
    tool.input.amounts?.(value, path, its);
    for (const x of its) if (!seen.has(x.path)) out.push(x);
    for (const x of its) seen.add(x.path);
  }
}

/** Drafts the body on `date` through the type's draft tool (no transaction). */
async function draftThroughTool(
  ctx: ToolContext,
  type: RecurringType,
  body: Record<string, unknown>,
  date: string,
  who: { agentId: string; reason: string; key: string }
): Promise<{ schemaName: string; name: string }> {
  const tool = TOOLS[type];
  const issues: FieldIssue[] = [];
  const parsed = tool.input.parse(
    {
      ...body,
      date,
      idempotencyKey: who.key.slice(0, 200),
      agentId: who.agentId,
      reason: who.reason,
    },
    '',
    issues
  );
  if (!parsed || issues.length)
    throw validationError(
      issues.map((i) => ({ ...i, field: i.field ? `body.${i.field}` : 'body' }))
    );
  const out = await tool
    .run({ ...ctx, taxesUnsaid: true }, parsed, stubCall(who.key))
    .catch((err: unknown) => {
      throw recurringCutRefusal(err) ?? err;
    });
  return out.reference as { schemaName: string; name: string };
}

/** Issue 261: a line on the other side's tax, with a recurring one's way out. */
const TAX_SIDE = 'VAT_TEMPLATE_WRONG_SIDE';
/** Issue 403: so does one whose tax puts VAT on imports on the supplier. */
export const isTaxRefusal = (code: unknown): code is string =>
  code === TAX_SIDE || code === IMPORT_VAT_ON_SUPPLIER;
const taxSideWords = (e: AgentToolError): string => {
  const line = `line ${String(e.details?.line)}`;
  const change =
    e.details?.coreCode === IMPORT_VAT_ON_SUPPLIER
      ? `take the tax off ${line}`
      : `change the tax of ${line}${
          e.details?.takes ? ` to ${String(e.details.takes)}` : ''
        }`;
  return `${e.message} The period stays due until it is drafted: ${change} with update_recurring_template, then call draft_due_recurring again.`;
};

/**
 * Issue 232 (cash forecast): a sales or purchase invoice run of a
 * template as its draft would be on `date`, in memory: the body parsed by
 * the draft tool's own input, then invoiceAsDrafted. Nothing is written.
 */
export async function invoiceRunPreview(
  fyo: Fyo,
  type: 'SalesInvoice' | 'PurchaseInvoice',
  body: Record<string, unknown>,
  date: string
): Promise<Doc> {
  const issues: FieldIssue[] = [];
  const parsed = TOOLS[type].input.parse(
    {
      ...body,
      date,
      idempotencyKey: 'forecast-preview',
      agentId: 'forecast',
      reason: 'cash forecast preview',
    },
    '',
    issues
  );
  if (!parsed || issues.length)
    throw validationError(
      issues.map((i) => ({ ...i, field: i.field ? `body.${i.field}` : 'body' }))
    );
  return invoiceAsDrafted(fyo, type, parsed as Record<string, unknown>);
}

/** Whether a drafted document is in a currency other than the company's. */
async function isForeign(
  fyo: Fyo,
  ref: { schemaName: string; name: string }
): Promise<boolean> {
  const company = fyo.singles.SystemSettings?.currency;
  if (ref.schemaName === 'JournalEntry') {
    const rows = (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account'],
      filters: { parent: ref.name },
    })) as { account: string }[];
    for (const r of rows) {
      const c = (await fyo.getValue('Account', r.account, 'currency')) as
        | string
        | undefined;
      if (c && company && c !== company) return true;
    }
    return false;
  }
  const doc = await loadRaw(fyo, ref.schemaName, ref.name);
  const c = doc?.currency as string | undefined;
  return Boolean(c && company && c !== company);
}

/**
 * An invoice to or from a party in another currency (lead point 3): refused
 * before the draft tool, which would ask for an exchange rate.
 */
async function assertCompanyCurrencyParty(
  fyo: Fyo,
  type: RecurringType,
  body: Record<string, unknown>
): Promise<void> {
  if (type === 'JournalEntry' || typeof body.party !== 'string') return;
  if (!(await fyo.db.exists('Party', body.party))) return;
  const company = fyo.singles.SystemSettings?.currency;
  const c = (await fyo.getValue('Party', body.party, 'currency')) as
    | string
    | undefined;
  if (c && company && c !== company)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `body.party: "${body.party}" is in ${c}: ${FOREIGN_REFUSAL}`,
      { field: 'body.party', reason: 'FOREIGN_CURRENCY' }
    );
}

/**
 * What the draft tool doesn't refuse but posting would: a foreign-currency
 * document (lead point 3) and an account disabled (core's ACCOUNT_DISABLED,
 * 8220d3d2), on the drafted document. Throws; the caller rolls back.
 */
async function assertRecurrable(
  fyo: Fyo,
  ref: { schemaName: string; name: string }
): Promise<void> {
  if (await isForeign(fyo, ref))
    throw new AgentToolError('VALIDATION_ERROR', `body: ${FOREIGN_REFUSAL}`, {
      field: 'body',
      reason: 'FOREIGN_CURRENCY',
    });
  const doc = await fyo.doc.getDoc(ref.schemaName, ref.name);
  const disabled = await disabledPostingAccounts(doc);
  if (disabled.length)
    throw new AgentToolError(
      'ACCOUNT_DISABLED',
      `body: posts to the disabled ${
        disabled.length === 1 ? 'account' : 'accounts'
      } ${disabled
        .map((a) => `"${a}"`)
        .join(', ')}: enable it, or change the template's body`,
      { field: 'body', accounts: disabled }
    );
}

/**
 * The body checked as the draft tool checks it, on `date`, rolled back:
 * nothing is kept. Refuses a foreign-currency document (lead point 3).
 */
export async function checkBody(
  ctx: ToolContext,
  type: RecurringType,
  body: Record<string, unknown>,
  date: string,
  who: { agentId: string; reason: string; key: string }
): Promise<void> {
  const issues = bodyIssues(type, body);
  if (issues.length) throw validationError(issues);
  await assertCompanyCurrencyParty(ctx.fyo, type, body);
  try {
    await withDbTransaction(ctx.fyo, async () => {
      const ref = await draftThroughTool(ctx, type, body, date, who);
      await assertRecurrable(ctx.fyo, ref);
      throw new RollBack();
    });
  } catch (err) {
    if (err instanceof RollBack) return;
    throw err;
  }
}

/** A posted or draft document's body, as its draft tool takes it. */
export async function bodyFromDocument(
  fyo: Fyo,
  type: RecurringType,
  name: string
): Promise<Record<string, unknown>> {
  if (!(await fyo.db.exists(type, name)))
    throw new AgentToolError(
      'NOT_FOUND',
      `fromDocument: ${type} "${name}" does not exist`,
      { field: 'fromDocument.name' }
    );
  const doc = await fyo.doc.getDoc(type, name, {
    skipDocumentCache: true,
  });
  if (doc.cancelled)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `fromDocument: ${type} "${name}" is cancelled`,
      { field: 'fromDocument.name' }
    );
  if (type === 'JournalEntry') {
    const lines = ((doc.accounts as Doc[]) ?? []).map((r) => {
      const debit = r.debit as { isZero(): boolean } | undefined;
      const credit = r.credit as { isZero(): boolean } | undefined;
      return {
        account: String(r.account),
        ...(debit && !debit.isZero() ? { debit: moneyToString(debit) } : {}),
        ...(credit && !credit.isZero()
          ? { credit: moneyToString(credit) }
          : {}),
        ...(r.party ? { party: String(r.party) } : {}),
        // Task fa1 (#246, lead's control 6): a line naming a fixed asset
        // keeps it; each draft is checked by the journal tool's rules.
        ...(r.fixedAsset ? { fixedAsset: String(r.fixedAsset) } : {}),
        ...(r.referenceName
          ? {
              against: {
                schemaName: String(r.referenceType),
                name: String(r.referenceName),
              },
            }
          : {}),
      };
    });
    return {
      ...(doc.entryType ? { entryType: String(doc.entryType) } : {}),
      ...(doc.userRemark ? { userRemark: String(doc.userRemark) } : {}),
      lines,
    };
  }
  if (doc.returnAgainst)
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `fromDocument: ${type} "${name}" is a return; a recurring document is an invoice`,
      { field: 'fromDocument.name' }
    );
  const accounts = await accountsToCopy(fyo, doc);
  const items = ((doc.items as Doc[]) ?? []).map((r, i) => ({
    item: String(r.item),
    // Issue 381: a purchase line's fixed asset account.
    ...(accounts[i] ? { account: accounts[i] } : {}),
    quantity: Number(r.quantity),
    rate: moneyToString(r.rate),
    tax: r.tax ? String(r.tax) : null,
    // Issue 258: without the document's own delivery day.
    ...(withoutDeliveredOn(r.description)
      ? { description: withoutDeliveredOn(r.description) }
      : {}),
  }));
  const accountField =
    type === 'SalesInvoice' ? 'receivableAccount' : 'payableAccount';
  return {
    party: String(doc.party),
    items,
    ...(doc.account ? { [accountField]: String(doc.account) } : {}),
    ...(doc.terms ? { terms: String(doc.terms) } : {}),
    ...(doc.currency &&
    doc.currency !== (fyo.singles.SystemSettings?.currency as string)
      ? { exchangeRate: moneyToString(doc.exchangeRate ?? 1) }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* Due periods and drafting                                            */
/* ------------------------------------------------------------------ */

/** The latest run of each period (a redraft adds a run after the first). */
export function lastRuns(t: Template): Map<string, Run> {
  const m = new Map<string, Run>();
  for (const r of t.runs) m.set(r.period, r);
  return m;
}

/**
 * Issue 258: a sale skipped because 8 % VAT had ended stays due: it is tried
 * again each time, until it is drafted (at another tax, or at 8 % when the
 * rate is extended). Its row keeps the last refusal.
 *
 * Issue 261: so does one on the other side's tax, drafted month after month
 * until that was refused: skipped for good, its bill would go missing.
 */
export const staysDue = (run: Run | undefined): boolean =>
  run?.outcome === 'skipped' &&
  (run.code === VAT_CUT_ENDED || isTaxRefusal(run.code));

/** The periods that are done: drafted, or skipped for good. */
function donePeriods(t: Template): Set<string> {
  return new Set(
    [...lastRuns(t)].filter(([, r]) => !staysDue(r)).map(([period]) => period)
  );
}

/** The scheduled dates on or before `asOf` still to do, oldest first. */
export function duePeriods(t: Template, asOf: string): string[] {
  const done = donePeriods(t);
  return periodsThrough(t, asOf).filter((p) => !done.has(p));
}

/** The first scheduled date still to do (overdue or next), or null. */
export function nextDue(t: Template, leftOut: string[] = []): string | null {
  const done = new Set([...donePeriods(t), ...leftOut]);
  let after: string | null = null;
  for (let i = 0; i < 10_000; i++) {
    const d = nextAfter(t, after);
    if (!d) return null;
    if (!done.has(d)) return d;
    after = d;
  }
  return null;
}

/**
 * The period's run (core-dev-2's review): one row per period, written as a
 * day (parseCalendarDate: local midnight, read back by its day in any
 * zone). A redraft updates the row in place; what it was goes in the reason.
 */
async function writeRun(fyo: Fyo, name: string, run: Run): Promise<void> {
  const doc = await fyo.doc.getDoc(RECURRING_TEMPLATE, name, {
    skipDocumentCache: true,
  });
  const values = {
    period: parseCalendarDate(run.period),
    outcome: run.outcome,
    referenceType: run.schemaName,
    document: run.document,
    code: run.code,
    reason: run.reason,
    by: run.by,
    at: new Date(),
  };
  const row = ((doc.runs as Doc[] | undefined) ?? []).find(
    (r) => dateOf(r.period) === run.period
  );
  if (row) await row.set(values);
  else await doc.append('runs', values);
  await doc.sync();
}

/** Those of `periods` that a person said need no draft. */
export async function periodsLeftOut(
  fyo: Fyo,
  template: string,
  periods: string[]
): Promise<string[]> {
  const answers = await latestAnswers(fyo);
  return periods.filter(
    (p) => answers.get(periodKey(template, p))?.answer === 'dismissed'
  );
}

/** The database failed, or another program has the file: no fault of a period. */
export const isFilesTrouble = (e: AgentToolError): boolean =>
  e.details?.coreError === 'DatabaseError' || e.details?.coreCode === FILE_BUSY;

export interface PeriodOutcome {
  template: string;
  period: string;
  outcome: 'drafted' | 'skipped';
  schemaName?: string;
  name?: string;
  code?: string;
  message?: string;
  /** Issue 258: what to check on a draft that was made (a bill at 8 %). */
  warning?: string;
}

/**
 * Drafts one period (or records it skipped), with its run, in one
 * transaction. The run is checked inside it: a period that already has a
 * run (unless `again`) is left as it is (null).
 *
 * Callers must be inside the write queue (`serialized()`, as every tool is
 * through invokeAgentTool): the run is read and written in one transaction
 * only on that condition. A future scheduled runner must use it too: a
 * heartbeat or any scheduled caller of draftPeriod goes through
 * `serialized()` (core-dev-2's re-check, lead r66).
 */
export async function draftPeriod(
  ctx: ToolContext,
  t: Template,
  period: string,
  who: { agentId: string; reason: string; key: string },
  options: { again?: boolean; lockDate: string | null }
): Promise<PeriodOutcome | null> {
  const { fyo } = ctx;
  return withDbTransaction(fyo, async () => {
    const fresh = await loadTemplate(fyo, t.name);
    if (!fresh) return null;
    const before = lastRuns(fresh).get(period);
    if (!options.again && before && !staysDue(before)) return null;
    // A person said that nothing is missing: nothing is drafted for it until
    // they take that back, or the customer may be billed twice.
    if ((await periodsLeftOut(fyo, t.name, [period])).length) {
      if (!options.again) return null;
      throw new AgentToolError(
        'CONFLICT',
        `period: a person said that ${period} of ${t.name} needs no document from here, or was entered another way. Only a person can take that back, on Home, Recurring documents that weren’t entered. Nothing was drafted.`,
        { field: 'period', reason: 'ANSWERED_BY_PERSON' }
      );
    }
    // A redraft keeps what the period's run was, in its reason.
    const was =
      options.again && before
        ? ` (before: ${before.outcome}${
            before.document ? ` ${before.document}` : ''
          }${before.code ? ` ${before.code}` : ''}${
            before.by ? ` by ${before.by}` : ''
          })`
        : '';
    const skip = async (code: string, message: string) => {
      // Issue 258: tried again with the same refusal, its row already says so.
      const same =
        !options.again && before?.code === code && before.reason === message;
      if (!same)
        await writeRun(fyo, t.name, {
          period,
          outcome: 'skipped',
          schemaName: null,
          document: null,
          code,
          reason: `${message}${was}`,
          by: who.agentId,
          at: null,
        });
      return {
        template: t.name,
        period,
        outcome: 'skipped' as const,
        code,
        message,
      };
    };
    if (options.lockDate && period <= options.lockDate)
      return skip(
        'PERIOD_LOCKED',
        `${period} is in the closed period (the books are closed up to ${options.lockDate})`
      );
    let ref: { schemaName: string; name: string };
    try {
      ref = await withDbTransaction(fyo, async () => {
        await assertCompanyCurrencyParty(fyo, t.documentType, t.body);
        const r = await draftThroughTool(
          ctx,
          t.documentType,
          t.body,
          period,
          who
        );
        await assertRecurrable(fyo, r);
        return r;
      });
    } catch (err) {
      const e = toAgentToolError(err);
      // The file's trouble, not the period's (finance-architect): it stays due.
      if (isFilesTrouble(e)) throw err;
      // Lead r43: a disabled account skips with ACCOUNT_DISABLED, whether the
      // draft tool refuses it (its shared message) or core's check does.
      if (isTaxRefusal(e.details?.coreCode))
        return skip(e.details?.coreCode as string, taxSideWords(e));
      const code = e.message.includes(DISABLED_MARK)
        ? 'ACCOUNT_DISABLED'
        : (e.details?.draftCode as string) || e.code;
      return skip(code, e.message);
    }
    await writeRun(fyo, t.name, {
      period,
      outcome: 'drafted',
      schemaName: ref.schemaName,
      document: ref.name,
      code: null,
      reason: options.again ? `${who.reason}${was}` : null,
      by: who.agentId,
      at: null,
    });
    const drafted = await fyo.doc.getDoc(ref.schemaName, ref.name, {
      skipDocumentCache: true,
    });
    const inCost = await vatInCostNote(drafted);
    // Its steps with it: this answer is where the agent gets them.
    const onSale = await vatOnDirectSaleNote(drafted);
    const twice = await billedTwiceNote(drafted, 'draft');
    const notes = [
      // First: whose it is comes before what is in it.
      await wasAnothersNote(fyo, fresh, period),
      t.documentType === 'JournalEntry' ? null : await vatCutNote(drafted),
      // Issue 462: maybe fuel, on a sale from 1 January 2027.
      await vatNotDeclaredNote(drafted),
      // Issue 287: VAT on 133, or a bill that leaves something on 3389 or has
      // VAT that the company owes itself (issue 351).
      await vatNotDeductedNote(drafted),
      // Issue 321: VAT on a sale of a company that pays it on revenue.
      // Issue 258: the period was billed by hand before.
      twice && { message: `${twice.words.en} ${twice.todo.en}` },
      onSale && { message: [onSale.message, ...onSale.steps].join(' ') },
      inCost?.left.length || inCost?.earlierYear || inCost?.selfOwed
        ? inCost
        : null,
    ].filter((n): n is NonNullable<typeof n> => n !== null);
    return {
      template: t.name,
      period,
      outcome: 'drafted' as const,
      schemaName: ref.schemaName,
      name: ref.name,
      ...(notes.length
        ? { warning: notes.map((n) => n.message).join(' ') }
        : {}),
    };
  });
}

/** The lock date in force (nothing dated on or before it posts). */
export async function lockDateOf(fyo: Fyo): Promise<string | null> {
  return (await getPeriodLock(fyo)).lockDate;
}

/* ------------------------------------------------------------------ */
/* What a page or agent reads                                          */
/* ------------------------------------------------------------------ */

async function documentStatus(
  fyo: Fyo,
  schemaName: string | null,
  name: string | null
): Promise<'draft' | 'posted' | 'cancelled' | 'discarded' | null> {
  if (!schemaName || !name) return null;
  const row = await loadRaw(fyo, schemaName, name);
  if (!row) return 'discarded';
  if (Number(row.cancelled)) return 'cancelled';
  return Number(row.submitted) ? 'posted' : 'draft';
}

/**
 * lead r66: the template's last RecurringTemplateChanged record: when, by
 * which tool, and its note ("<tool> by <agent>: <reason>"); null before any.
 */
async function lastChangeOf(fyo: Fyo, name: string) {
  // lead r70 (verifier-2 r75 note 2): the newest by created, and by the
  // record's name when two share a millisecond.
  const rows = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'source', 'note', 'created'],
    filters: { targetType: RECURRING_TEMPLATE, targetName: name },
  })) as Record<string, unknown>[];
  const key = (x: Record<string, unknown>) =>
    `${new Date(x.created as string).toISOString()}\u0000${String(x.name)}`;
  const [r] = rows.sort((a, b) =>
    key(a) < key(b) ? 1 : key(a) > key(b) ? -1 : 0
  );
  if (!r) return null;
  const created = r.created as Date | string | null;
  return {
    auditRecord: r.name as string,
    tool: r.source as string,
    note: (r.note as string) ?? null,
    at: created ? new Date(created).toISOString() : null,
  };
}

export async function templateView(
  fyo: Fyo,
  t: Template,
  asOf: string,
  withRuns: boolean
) {
  const last = [...t.runs].reverse().find((r) => r.outcome === 'drafted');
  const body = t.body;
  const lines = (body.items ?? body.lines) as
    | Record<string, unknown>[]
    | undefined;
  // What a person answered isn't drafted (issue 308), so it isn't due here.
  const due = duePeriods(t, asOf);
  const leftOut = due.length ? await periodsLeftOut(fyo, t.name, due) : [];
  const next = nextDue(t, leftOut);
  return {
    name: t.name,
    documentType: t.documentType,
    party: str(body.party),
    firstAccount:
      t.documentType === 'JournalEntry' ? str(lines?.[0]?.account) : null,
    lines: lines?.length ?? 0,
    schedule: {
      frequency: t.frequency,
      interval: t.interval,
      dayOfMonth: t.dayOfMonth,
      startDate: t.startDate,
      endDate: t.endDate,
      count: t.count,
      inWords: describeSchedule(t),
    },
    disabled: t.disabled,
    ended: next === null,
    nextDue: t.disabled ? null : next,
    dueAsOf: t.disabled ? [] : due.filter((p) => !leftOut.includes(p)),
    lastDrafted: last
      ? {
          period: last.period,
          schemaName: last.schemaName,
          name: last.document,
          status: await documentStatus(fyo, last.schemaName, last.document),
        }
      : null,
    agentId: t.agentId,
    lastChange: await lastChangeOf(fyo, t.name),
    ...(withRuns
      ? {
          body,
          runs: await Promise.all(
            t.runs.map(async (r) => ({
              ...r,
              status:
                r.outcome === 'drafted'
                  ? await documentStatus(fyo, r.schemaName, r.document)
                  : null,
            }))
          ),
        }
      : {}),
  };
}

export async function listTemplates(fyo: Fyo): Promise<string[]> {
  return (
    (await fyo.db.getAllRaw(RECURRING_TEMPLATE, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
}

export { isScheduled };
