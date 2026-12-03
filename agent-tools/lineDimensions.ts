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
 */
import type { Fyo } from 'fyo';
import type { Doc } from 'fyo/model/doc';
import {
  DimensionError,
  assertLineDimensions,
} from 'models/baseModels/CostCenter/dimensions';
import { ModelNameEnum } from 'models/types';
import { AgentToolError, dimensionPath, toAgentToolError } from './errors';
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
 * A journal entry's DimensionError on its tool's input: the core's table
 * is `accounts`, the tool's `lines`.
 */
export function onJournalLines(err: unknown): unknown {
  if (!(err instanceof DimensionError)) return err;
  const e = toAgentToolError(err);
  const field = typeof e.details?.field === 'string' ? e.details.field.replace(/^accounts\[/, 'lines[') : undefined;
  return new AgentToolError(e.code, e.message, { ...(e.details ?? {}), ...(field ? { field } : {}) });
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
    return null;
  } catch (err) {
    if (!(err instanceof DimensionError)) throw err;
    // verifier-2 r90 note 1: a journal entry's line as its tool names it
    // (`lines`, not the core's `accounts`), as the save-time refusal does.
    const line = dimensionPath(err);
    return {
      code: err.code,
      message: err.message,
      line:
        line && doc.schemaName === 'JournalEntry'
          ? line.replace(/^accounts\[/, 'lines[')
          : line,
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
