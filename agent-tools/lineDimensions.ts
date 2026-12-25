/**
 * #42 P4 commit 3 (lead r113/r114): a draft line's cost centre and project
 * through the tools.
 *
 * The rules are the core's (models/baseModels/CostCenter/dimensions.ts,
 * #42 P2), checked at a draft's save and at submit. Its refusal names the
 * line (core2 r75: table, line, field), so the tools give it on the line's
 * own input (`items[2].costCenter`), with the core's code in
 * `details.reason` (errors.ts); the tools check only that a name exists:
 * - an unknown centre or project;
 * - a group centre (COST_CENTER_GROUP), a disabled one
 *   (COST_CENTER_DISABLED);
 * - a closed project (PROJECT_CLOSED), a disabled one (PROJECT_DISABLED);
 * - on an invoice or journal line whose account isn't an income or expense
 *   account (DIMENSION_ON_BALANCE_SHEET).
 *
 * Omitted or null: the core's default (the line's item's, else its
 * account's: an enabled leaf, on an income or expense account only), which
 * it fills at save; so null can't force "no centre" where a default exists
 * (lead decision 3). The project comes from the line only.
 *
 * At the request (request_approval, request_batch_approval), the core's
 * own check, read-only (assertLineDimensions), refuses a draft whose centre
 * was disabled or project closed after it was saved, as #63's
 * assertDraftPostable does.
 *
 * #90 (lead core2-task r116, agent-dev's reading P2): a journal entry's
 * donor restrictions too, the core's own check read-only
 * (assertJournalRestrictions): a release that no longer fits what is left
 * (another posted since it was drafted), a restriction retired or deleted
 * since. The core refuses those at submit, so no approval is asked.
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import type { Money } from 'pesa';
import {
  DimensionError,
  assertLineDimensions,
} from 'models/baseModels/CostCenter/dimensions';
import {
  RestrictionError,
  assertInvoiceRestrictions,
  assertJournalRestrictions,
} from 'models/baseModels/DonorRestriction/restrictions';
import { ModelNameEnum } from 'models/types';
import { dimensionKey } from 'models/inventory/lineAllocation';
import { AgentToolError, FieldIssue, dimensionPath, validationError } from './errors';
import { notPostable } from './outflowsPostable';
import { s } from './spec';

/** The two inputs every dimension-bearing line takes. */
export const dimensionInputs = {
  costCenter: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#42: the line's cost centre (list_dimensions): an enabled centre that isn't a group. Omitted or null: the item's default centre, else the account's, if any (null can't clear a default). Only on an income or expense line; it reaches that ledger row.",
      })
    )
  ),
  project: s.optional(
    s.nullable(
      s.string({
        max: 140,
        description:
          "#42: the line's project (list_dimensions): an open, enabled project. Only on an income or expense line.",
      })
    )
  ),
};

export interface LineDimensions {
  costCenter?: string | null;
  project?: string | null;
}

/**
 * #42 (lead r122 item 5): the lines of one document are unique per item,
 * cost centre and project. Lines of one item may differ by centre or
 * project: the core links a credit note's, a transfer's and an order's
 * lines to the invoice's by item, rate, centre and project
 * (Invoice.getReturnableByLine, lineAllocation.ts), so each centre's line
 * is returned, shipped and billed on its own.
 */
export const LINES_DIFFER =
  'Lines of one item may differ by cost centre or project';

const keyWords = (line: LineDimensions) => {
  const centre = dimensionKey(line.costCenter);
  const project = dimensionKey(line.project);
  return `${centre ? `cost centre ${centre}` : 'no cost centre'}, ${
    project ? `project ${project}` : 'no project'
  }`;
};

/**
 * Issue 371: `prices` are the items that a bill's receipt has at several prices
 * (or some for free). Its lines for them may differ by price too, as the draft
 * that Pacioli makes from the receipt has them.
 */
const lineKey = (
  line: LineDimensions & { item: string; rate?: unknown },
  prices?: Set<string>
) =>
  [
    line.item,
    dimensionKey(line.costCenter) ?? '',
    dimensionKey(line.project) ?? '',
    ...(prices?.has(line.item) ? [String(Number(line.rate ?? 0))] : []),
  ].join('\u0000');

const combineWords = (
  line: LineDimensions & { item: string },
  i: number,
  prices?: Set<string>
) =>
  prices?.has(line.item)
    ? `Item "${line.item}" is on line ${i + 1} already at the same price, with the same cost centre and project (${keyWords(line)}); combine the lines. ${LINES_DIFFER}, and on this bill by price.`
    : `Item "${line.item}" is on line ${i + 1} already with the same cost centre and project (${keyWords(line)}); combine the lines. ${LINES_DIFFER}.`;

/**
 * Lines repeating an earlier line's item, cost centre and project, on
 * `${table}[j].item`. On the input: a centre left out counts as none here;
 * the saved draft is checked again with its defaults (storedLineIssues).
 */
export function repeatedLineIssues(
  lines: (LineDimensions & { item: string; rate?: unknown; donorRestriction?: string | null; cooperativePurpose?: string })[],
  table = 'items',
  prices?: Set<string>
): FieldIssue[] {
  const first = new Map<string, number>();
  const issues: FieldIssue[] = [];
  lines.forEach((line, j) => {
    const key = lineKey(line, prices);
    const i = first.get(key);
    if (i === undefined) {
      first.set(key, j);
      return;
    }
    // agent r219 S3 (the lead; Product/UX words-r220 C): lines of one item
    // that differ only by donor restriction go on two invoices: a return
    // matches lines by item, rate, centre and project, so it couldn't tell
    // them apart.
    const restrictionOf = (l: { donorRestriction?: string | null }) => l.donorRestriction?.trim() || null;
    const a = restrictionOf(lines[i]);
    const b = restrictionOf(line);
    if ((a ?? '').toLowerCase() !== (b ?? '').toLowerCase()) {
      const side = (r: string | null) => (r ? `the gift with "${r}"` : 'the one without a restriction');
      issues.push({
        field: `${table}[${j}].item`,
        message: `Item "${line.item}" is on line ${i + 1} already, with the same cost centre and project but another donor restriction. Lines of one item can't differ by donor restriction alone. Put ${side(a)} and ${side(b)} on two invoices. Nothing was saved.`,
      });
      return;
    }
    // Issue 265: a return couldn't tell two purposes apart either, and a
    // supplier's bill is one document: a centre or project of its own can.
    if ((lines[i].cooperativePurpose ?? '') !== (line.cooperativePurpose ?? '')) {
      issues.push({
        field: `${table}[${j}].item`,
        message: `Item "${line.item}" is on line ${i + 1} already, with the same cost centre and project but another cooperativePurpose. Lines of one item can't differ by purpose alone. Give one of the two its own cost centre or project. Nothing was saved.`,
      });
      return;
    }
    issues.push({
      field: `${table}[${j}].item`,
      message: combineWords(line, i, prices),
    });
  });
  return issues;
}

/**
 * The saved draft's lines, with the core's defaults filled: a line that
 * left its centre out takes the item's or account's default, which may be
 * another line's centre. Refused on `${table}[j].costCenter`; called in the
 * save's transaction, so nothing is kept.
 */
export function assertStoredLinesUnique(
  doc: Doc,
  given: LineDimensions[],
  table = 'items',
  prices?: Set<string>
): void {
  const rows = (doc.items as Doc[]) ?? [];
  const first = new Map<string, number>();
  const issues: FieldIssue[] = [];
  rows.forEach((row, j) => {
    const line = { item: row.item as string, costCenter: row.costCenter as string | null, project: row.project as string | null };
    const rate = (row.rate as Money | undefined)?.float;
    const key = lineKey({ ...line, rate }, prices);
    const i = first.get(key);
    if (i === undefined) {
      first.set(key, j);
      return;
    }
    // Issue 371: at one price, in another unit.
    if (prices?.has(line.item) && lineKey({ ...given[i], item: '' }) === lineKey({ ...given[j], item: '' })) {
      issues.push({ field: `${table}[${j}].item`, message: combineWords(line, i, prices) });
      return;
    }
    // Only a default can make two saved lines alike (the input's are
    // unique): name the line that took it, the later one if both did.
    const at = !dimensionKey(given[j]?.costCenter) ? j : i;
    issues.push({
      field: `${table}[${at}].costCenter`,
      message: `Item "${line.item}" on line ${at + 1} takes cost centre ${String(
        line.costCenter
      )} (the item's or account's default), so lines ${i + 1} and ${j + 1} have the same cost centre and project (${keyWords(
        line
      )}); give line ${at + 1} its own cost centre, or combine the lines. ${LINES_DIFFER}.`,
    });
  });
  if (issues.length) throw validationError(issues);
}

/** Set what the line gave (omitted: left to the core's default). */
export async function setLineDimensions(row: Doc, line: LineDimensions): Promise<void> {
  if (line.costCenter !== undefined) await row.set('costCenter', line.costCenter || null);
  if (line.project !== undefined) await row.set('project', line.project || null);
}

type Raw = Record<string, unknown>;

/**
 * The names a draft's lines give exist (an unknown one is the core's bare
 * link error otherwise), said on `${table}[i].costCenter` / `.project`.
 * The rules themselves are the core's, at save: its DimensionError names
 * the line (errors.ts maps it there).
 */
export async function checkRowDimensions(fyo: Fyo, rows: Doc[], table: string): Promise<void> {
  for (const [i, row] of rows.entries())
    await checkLineDimension(fyo, `${table}[${i}]`, {
      costCenter: (row.costCenter as string | null) ?? null,
      project: (row.project as string | null) ?? null,
    });
}

/** One line's names exist (see checkRowDimensions). */
export async function checkLineDimension(
  fyo: Fyo,
  path: string,
  line: { costCenter?: string | null; project?: string | null }
): Promise<void> {
  if (line.costCenter && !(await fyo.db.exists(ModelNameEnum.CostCenter, line.costCenter)))
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${path}.costCenter: cost centre "${line.costCenter}" does not exist; create it with create_cost_center`,
      { field: `${path}.costCenter` }
    );
  if (line.project && !(await fyo.db.exists(ModelNameEnum.Project, line.project)))
    throw new AgentToolError(
      'VALIDATION_ERROR',
      `${path}.project: project "${line.project}" does not exist; create it with create_project`,
      { field: `${path}.project` }
    );
}

/**
 * The core's refusal of `doc`'s dimensions now (a draft), else null; `line`
 * is the line it names as the drafting tool calls it (`items[0].costCenter`;
 * a journal entry's `lines[0].costCenter`).
 */
export async function dimensionRefusal(
  doc: Doc
): Promise<{ code: string; message: string; line: string | null } | null> {
  if (doc.submitted || doc.cancelled) return null;
  try {
    await assertLineDimensions(doc);
  } catch (err) {
    if (!(err instanceof DimensionError)) throw err;
    // A journal entry's line is named `lines[…]`, as its tool names it.
    return { code: err.code, message: err.message, line: dimensionPath(err) };
  }
  const journal = doc.schemaName === ModelNameEnum.JournalEntry;
  // #90 (core2 r169b): an invoice's lines name restrictions too.
  const invoice =
    doc.schemaName === ModelNameEnum.SalesInvoice ||
    doc.schemaName === ModelNameEnum.PurchaseInvoice;
  if (!journal && !invoice) return null;
  try {
    // #90: reads only (posted rows, the restriction records; an invoice's
    // own posting preview).
    if (journal) await assertJournalRestrictions(doc);
    else await assertInvoiceRestrictions(doc, { atRequest: true });
    return null;
  } catch (err) {
    if (!(err instanceof RestrictionError)) throw err;
    // An invoice's discount refusal names the invoice's own field.
    const whole =
      err.field === 'discountAmount' ||
      err.field === 'discountPercent' ||
      err.field === 'loyaltyPoints';
    return {
      code: err.code,
      message: err.message,
      line: whole
        ? err.field ?? null
        : err.line !== undefined && err.field
        ? `${journal ? 'lines' : 'items'}[${err.line}].${err.field}`
        : null,
    };
  }
}

/** request_approval: a draft whose dimensions the core would refuse at submit. */
export async function assertDimensionsPostable(doc: Doc, field: string): Promise<void> {
  const refusal = await dimensionRefusal(doc);
  if (!refusal) return;
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    `${field}: ${notPostable(doc, refusal.message)} No approval was requested.`,
    {
      field,
      schemaName: doc.schemaName,
      name: doc.name as string,
      coreCode: refusal.code,
      // The document's line (lead r116): change it, then ask again.
      ...(refusal.line ? { line: refusal.line } : {}),
    }
  );
}
