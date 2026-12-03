/**
 * #42 P4 commit 3 (lead r113/r114): a draft line's cost centre and project
 * through the tools.
 *
 * The rules are the core's (models/baseModels/CostCenter/dimensions.ts,
 * #42 P2), checked at a draft's save and at submit. They're said here
 * first, on the line's own input (`items[2].costCenter`), with the core's
 * code in `details.reason`:
 * - an unknown centre or project;
 * - a group centre (COST_CENTER_GROUP), a disabled one
 *   (COST_CENTER_DISABLED);
 * - a closed project (PROJECT_CLOSED), a disabled one (PROJECT_DISABLED);
 * - on an invoice or journal line whose account isn't an income or expense
 *   account (DIMENSION_ON_BALANCE_SHEET).
 * The core still checks at save; its refusal is mapped in errors.ts.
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
  isProfitAndLoss,
} from 'models/baseModels/CostCenter/dimensions';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from './errors';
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
 * The line's dimensions against the core's rules, in its own words, on
 * `${table}[i].costCenter` / `.project`. `account` is the line's account
 * for an invoice or journal line (null for a stock or order line).
 */
export async function checkLineDimension(
  fyo: Fyo,
  path: string,
  line: { costCenter?: string | null; project?: string | null; account?: string | null },
  byAccount: boolean
): Promise<void> {
  const fail = (field: string, message: string, reason?: string) =>
    new AgentToolError('VALIDATION_ERROR', `${path}.${field}: ${message}`, {
      field: `${path}.${field}`,
      ...(reason ? { reason, coreCode: reason } : {}),
    });
  const costCenter = line.costCenter || null;
  const project = line.project || null;
  if (costCenter) {
    const c = (
      (await fyo.db.getAllRaw(ModelNameEnum.CostCenter, {
        fields: ['isGroup', 'disabled'],
        filters: { name: costCenter },
      })) as Raw[]
    )[0];
    if (!c) throw fail('costCenter', `cost centre "${costCenter}" does not exist; create it with create_cost_center`);
    if (Number(c.isGroup))
      throw fail('costCenter', `cost centre ${costCenter} is a group; a line takes a cost centre under it.`, 'COST_CENTER_GROUP');
    if (Number(c.disabled))
      throw fail('costCenter', `cost centre ${costCenter} is disabled.`, 'COST_CENTER_DISABLED');
  }
  if (project) {
    const p = (
      (await fyo.db.getAllRaw(ModelNameEnum.Project, {
        fields: ['status', 'disabled'],
        filters: { name: project },
      })) as Raw[]
    )[0];
    if (!p) throw fail('project', `project "${project}" does not exist; create it with create_project`);
    if (p.status === 'closed') throw fail('project', `project ${project} is closed.`, 'PROJECT_CLOSED');
    if (Number(p.disabled)) throw fail('project', `project ${project} is disabled.`, 'PROJECT_DISABLED');
  }
  if ((costCenter || project) && byAccount && line.account && !(await isProfitAndLoss(fyo, line.account)))
    throw fail(
      costCenter ? 'costCenter' : 'project',
      `account ${line.account} isn't an income or expense account; only income and expense lines take a cost centre or project.`,
      'DIMENSION_ON_BALANCE_SHEET'
    );
}

/** Each row of a built draft (`table`: the input's name for its lines). */
export async function checkRowDimensions(
  fyo: Fyo,
  rows: Doc[],
  table: string,
  byAccount: boolean
): Promise<void> {
  for (const [i, row] of rows.entries())
    await checkLineDimension(
      fyo,
      `${table}[${i}]`,
      {
        costCenter: (row.costCenter as string | null) ?? null,
        project: (row.project as string | null) ?? null,
        account: byAccount ? ((row.account as string | null) ?? null) : null,
      },
      byAccount
    );
}

/** The core's refusal of `doc`'s dimensions now (a draft), else null. */
export async function dimensionRefusal(doc: Doc): Promise<{ code: string; message: string } | null> {
  if (doc.submitted || doc.cancelled) return null;
  try {
    await assertLineDimensions(doc);
    return null;
  } catch (err) {
    if (!(err instanceof DimensionError)) throw err;
    return { code: err.code, message: err.message };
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
    }
  );
}
