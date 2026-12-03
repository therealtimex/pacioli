/**
 * #42 P4 (lead r113/r114): cost centres and projects, the masters. The
 * rules are the core's (models/baseModels/CostCenter, Project): a cost
 * centre is a tree, its parent a group, fixed once saved; a group with
 * children stays a group; a line takes a leaf, enabled centre and an open,
 * enabled project (P2, refused at a document's save). Master data: posts
 * nothing, so no approval. Each change leaves an AuditRecord
 * (CostCenterAdded / CostCenterChanged / ProjectAdded / ProjectChanged)
 * with before and after, in the transaction that writes it.
 *
 * No delete: a centre or project is retired by disabling it (or closing a
 * project); the core refuses deleting one in use (DIMENSION_IN_USE).
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import {
  ConfigAuditKind,
  configAuditName,
  recordConfigAudit,
} from '../auditLog';
import { AgentToolError, fieldError, toAgentToolError } from '../errors';
import { InferShape, s, writeFields } from '../spec';
import { ReadTool, WriteTool } from '../types';

const COST_CENTER = ModelNameEnum.CostCenter;
const PROJECT = ModelNameEnum.Project;
type Raw = Record<string, unknown>;

export interface CostCenterView {
  name: string;
  parent: string | null;
  isGroup: boolean;
  disabled: boolean;
}
export interface ProjectView {
  name: string;
  party: string | null;
  status: 'open' | 'closed';
  disabled: boolean;
}

async function costCenterOf(fyo: Fyo, name: string): Promise<CostCenterView | null> {
  const r = (
    (await fyo.db.getAllRaw(COST_CENTER, {
      fields: ['name', 'parentCostCenter', 'isGroup', 'disabled'],
      filters: { name },
    })) as Raw[]
  )[0];
  return r
    ? {
        name: r.name as string,
        parent: (r.parentCostCenter as string) || null,
        isGroup: Boolean(Number(r.isGroup)),
        disabled: Boolean(Number(r.disabled)),
      }
    : null;
}

async function projectOf(fyo: Fyo, name: string): Promise<ProjectView | null> {
  const r = (
    (await fyo.db.getAllRaw(PROJECT, {
      fields: ['name', 'party', 'status', 'disabled'],
      filters: { name },
    })) as Raw[]
  )[0];
  return r
    ? {
        name: r.name as string,
        party: (r.party as string) || null,
        status: r.status === 'closed' ? 'closed' : 'open',
        disabled: Boolean(Number(r.disabled)),
      }
    : null;
}

/** A name taken by another record of the schema, letter case ignored. */
async function taken(fyo: Fyo, schemaName: string, name: string): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(schemaName, { fields: ['name'] })) as { name: string }[];
  return rows.find((r) => r.name.toLowerCase() === name.toLowerCase())?.name ?? null;
}

/** The core's refusal of a save, on `field` (its words kept). */
function saveError(err: unknown, field: string): AgentToolError {
  const e = toAgentToolError(err);
  if (e.code === 'VALIDATION_ERROR' || e.code === 'BUSINESS_RULE_VIOLATION')
    return new AgentToolError(e.code, e.message, { ...(e.details ?? {}), field });
  return e;
}

/** Write `doc` and its AuditRecord, and attach the call, in one transaction. */
async function recorded(
  fyo: Fyo,
  args: {
    tool: string;
    kind: ConfigAuditKind;
    schemaName: string;
    name: string;
    key: string;
    agentId: string;
    reason: string;
    before: unknown;
    write: () => Promise<void>;
    after: () => Promise<unknown>;
    attach: () => Promise<void>;
    field: string;
  }
): Promise<string> {
  try {
    return await withDbTransaction(fyo, async () => {
      await args.write();
      const record = await recordConfigAudit(fyo, {
        tool: args.tool,
        kind: args.kind,
        key: args.key,
        agentId: args.agentId,
        reason: args.reason,
        targetType: args.schemaName,
        targetName: args.name,
        before: args.before,
        after: await args.after(),
      });
      await args.attach();
      return record;
    });
  } catch (err) {
    throw saveError(err, args.field);
  }
}

/** A call resumed after a crash (attached, then stopped): its record and the state now. */
async function resumedRecord(fyo: Fyo, key: string, name: string): Promise<string | null> {
  const id = configAuditName(key, name);
  return (await fyo.db.exists(ModelNameEnum.AuditRecord, id)) ? id : null;
}

/* ------------------------------------------------------------------ */
/* Cost centres                                                         */
/* ------------------------------------------------------------------ */

const createCostCenterInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'The cost centre, e.g. "Hanoi branch".' }),
  parent: s.optional(
    s.string({ max: 140, description: 'A group cost centre to put it under; omit for a top-level one.' })
  ),
  isGroup: s.optional(
    s.boolean('A group holds other cost centres and is never on a line itself. Default false.')
  ),
});

export const createCostCenterTool: WriteTool = {
  name: 'create_cost_center',
  kind: 'write',
  description:
    "#42: add a cost centre (a branch, department or other part of the business whose income and expenses are read apart): a recorded configuration change, posts nothing, no approval. A tree: `parent` is a group (isGroup), fixed once saved; a line takes a centre that isn't a group. Refused: a name taken, letter case ignored (CONFLICT on name); a parent that doesn't exist or isn't a group (VALIDATION_ERROR on parent). Leaves an AuditRecord (CostCenterAdded). Lines take it with costCenter on drafts' lines; list_dimensions lists them.",
  input: createCostCenterInput,
  async run(ctx, input: InferShape<typeof createCostCenterInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === COST_CENTER && (await fyo.db.exists(COST_CENTER, call.reference.name)))
      return {
        result: {
          costCenter: await costCenterOf(fyo, call.reference.name),
          changed: true,
          auditRecord: await resumedRecord(fyo, call.key, call.reference.name),
        },
        reference: call.reference,
      };
    const name = input.name.trim();
    const existing = await taken(fyo, COST_CENTER, name);
    if (existing)
      throw new AgentToolError(
        'CONFLICT',
        `name: cost centre "${existing}" already exists${
          existing === name ? '' : ' (names are compared without regard to letter case)'
        }; change it with update_cost_center, or choose another name`,
        { field: 'name', existing: await costCenterOf(fyo, existing) }
      );
    const parent = input.parent?.trim() || null;
    if (parent) {
      const p = await costCenterOf(fyo, parent);
      if (!p)
        throw fieldError('parent', `cost centre "${parent}" does not exist; create it (isGroup true) first`);
      if (!p.isGroup)
        throw fieldError('parent', `cost centre "${parent}" isn't a group; a cost centre goes under a group`);
    }
    const auditRecord = await recorded(fyo, {
      tool: 'create_cost_center',
      kind: 'CostCenterAdded',
      schemaName: COST_CENTER,
      name,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before: null,
      write: async () => {
        await fyo.doc
          .getNewDoc(COST_CENTER, { name, parentCostCenter: parent, isGroup: Boolean(input.isGroup) })
          .sync();
      },
      after: () => costCenterOf(fyo, name),
      attach: () => call.attach(COST_CENTER, name),
      field: 'name',
    });
    return {
      result: { costCenter: await costCenterOf(fyo, name), changed: true, auditRecord },
      reference: { schemaName: COST_CENTER, name },
    };
  },
};

const updateCostCenterInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'The cost centre to change.' }),
  isGroup: s.optional(
    s.boolean('Make it a group (it then holds others) or a leaf; a group with children stays a group.')
  ),
  disabled: s.optional(
    s.boolean('Disabled: no new line takes it (refused at save); posted documents keep it. The way to retire one.')
  ),
});

export const updateCostCenterTool: WriteTool = {
  name: 'update_cost_center',
  kind: 'write',
  description:
    "#42: change a cost centre's isGroup or disabled (a recorded configuration change, no approval). Its parent can't change once saved, and it isn't renamed (lines and the ledger name it). Refused: an unknown centre (NOT_FOUND on name); a group with children made a leaf, or a centre used on any line (a draft's or an order's too) or ledger row made a group (BUSINESS_RULE_VIOLATION on isGroup, the core's words, naming the uses): add a new group with new centres under it instead, and disable the old one to retire it. Nothing to change: changed false, no record. Leaves an AuditRecord (CostCenterChanged) with before and after.",
  input: updateCostCenterInput,
  async run(ctx, input: InferShape<typeof updateCostCenterInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === COST_CENTER && call.reference.name === input.name)
      return {
        result: {
          costCenter: await costCenterOf(fyo, input.name),
          changed: true,
          auditRecord: await resumedRecord(fyo, call.key, input.name),
        },
        reference: call.reference,
      };
    const before = await costCenterOf(fyo, input.name);
    if (!before) throw fieldError('name', `cost centre "${input.name}" does not exist`, 'NOT_FOUND');
    const set: Raw = {};
    if (input.isGroup !== undefined && input.isGroup !== before.isGroup) set.isGroup = input.isGroup;
    if (input.disabled !== undefined && input.disabled !== before.disabled) set.disabled = input.disabled;
    if (!Object.keys(set).length)
      return {
        result: { costCenter: before, changed: false, auditRecord: null },
        reference: { schemaName: COST_CENTER, name: input.name },
      };
    const auditRecord = await recorded(fyo, {
      tool: 'update_cost_center',
      kind: 'CostCenterChanged',
      schemaName: COST_CENTER,
      name: input.name,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before,
      write: async () => {
        const doc = await fyo.doc.getDoc(COST_CENTER, input.name, { skipDocumentCache: true });
        await doc.setAndSync(set as never);
      },
      after: () => costCenterOf(fyo, input.name),
      attach: () => call.attach(COST_CENTER, input.name),
      field: 'isGroup' in set ? 'isGroup' : 'disabled',
    });
    return {
      result: { costCenter: await costCenterOf(fyo, input.name), changed: true, auditRecord },
      reference: { schemaName: COST_CENTER, name: input.name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* Projects                                                             */
/* ------------------------------------------------------------------ */

async function assertParty(fyo: Fyo, party: string | null | undefined) {
  if (party && !(await fyo.db.exists('Party', party)))
    throw fieldError('party', `party "${party}" does not exist; create it with create_party`);
}

const STATUSES = ['open', 'closed'] as const;

const createProjectInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'The project, e.g. "Warehouse fit-out 2026".' }),
  party: s.optional(s.string({ max: 200, description: 'The customer or supplier it is for, if any.' })),
  status: s.optional(s.enum(STATUSES, 'Default "open". A closed project is refused on new lines.')),
});

export const createProjectTool: WriteTool = {
  name: 'create_project',
  kind: 'write',
  description:
    '#42: add a project, whose income and expenses are read apart (a recorded configuration change, posts nothing, no approval). Refused: a name taken, letter case ignored (CONFLICT on name); an unknown party (VALIDATION_ERROR on party). Leaves an AuditRecord (ProjectAdded). Lines take it with `project` on drafts\' lines (an open, enabled project only); list_dimensions lists them.',
  input: createProjectInput,
  async run(ctx, input: InferShape<typeof createProjectInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === PROJECT && (await fyo.db.exists(PROJECT, call.reference.name)))
      return {
        result: {
          project: await projectOf(fyo, call.reference.name),
          changed: true,
          auditRecord: await resumedRecord(fyo, call.key, call.reference.name),
        },
        reference: call.reference,
      };
    const name = input.name.trim();
    const existing = await taken(fyo, PROJECT, name);
    if (existing)
      throw new AgentToolError(
        'CONFLICT',
        `name: project "${existing}" already exists${
          existing === name ? '' : ' (names are compared without regard to letter case)'
        }; change it with update_project, or choose another name`,
        { field: 'name', existing: await projectOf(fyo, existing) }
      );
    await assertParty(fyo, input.party);
    const auditRecord = await recorded(fyo, {
      tool: 'create_project',
      kind: 'ProjectAdded',
      schemaName: PROJECT,
      name,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before: null,
      write: async () => {
        await fyo.doc
          .getNewDoc(PROJECT, { name, party: input.party || null, status: input.status ?? 'open' })
          .sync();
      },
      after: () => projectOf(fyo, name),
      attach: () => call.attach(PROJECT, name),
      field: 'name',
    });
    return {
      result: { project: await projectOf(fyo, name), changed: true, auditRecord },
      reference: { schemaName: PROJECT, name },
    };
  },
};

const updateProjectInput = s.object({
  ...writeFields,
  name: s.string({ max: 140, description: 'The project to change.' }),
  party: s.optional(s.nullable(s.string({ max: 200, description: 'null clears it.' }))),
  status: s.optional(s.enum(STATUSES, 'closed: no new line takes it; posted documents keep it.')),
  disabled: s.optional(s.boolean('Disabled: no new line takes it.')),
});

export const updateProjectTool: WriteTool = {
  name: 'update_project',
  kind: 'write',
  description:
    "#42: change a project's party, status (open or closed) or disabled (a recorded configuration change, no approval). It isn't renamed (lines and the ledger name it). Refused: an unknown project (NOT_FOUND on name) or party (VALIDATION_ERROR on party). Nothing to change: changed false, no record. Leaves an AuditRecord (ProjectChanged) with before and after. Closing or disabling one doesn't touch posted documents; a draft that names it is then refused at request_approval.",
  input: updateProjectInput,
  async run(ctx, input: InferShape<typeof updateProjectInput.shape>, call) {
    const { fyo } = ctx;
    if (call.reference?.schemaName === PROJECT && call.reference.name === input.name)
      return {
        result: {
          project: await projectOf(fyo, input.name),
          changed: true,
          auditRecord: await resumedRecord(fyo, call.key, input.name),
        },
        reference: call.reference,
      };
    const before = await projectOf(fyo, input.name);
    if (!before) throw fieldError('name', `project "${input.name}" does not exist`, 'NOT_FOUND');
    await assertParty(fyo, input.party);
    const set: Raw = {};
    if (input.party !== undefined && (input.party || null) !== before.party) set.party = input.party || null;
    if (input.status !== undefined && input.status !== before.status) set.status = input.status;
    if (input.disabled !== undefined && input.disabled !== before.disabled) set.disabled = input.disabled;
    if (!Object.keys(set).length)
      return {
        result: { project: before, changed: false, auditRecord: null },
        reference: { schemaName: PROJECT, name: input.name },
      };
    const auditRecord = await recorded(fyo, {
      tool: 'update_project',
      kind: 'ProjectChanged',
      schemaName: PROJECT,
      name: input.name,
      key: call.key,
      agentId: input.agentId,
      reason: input.reason,
      before,
      write: async () => {
        const doc = await fyo.doc.getDoc(PROJECT, input.name, { skipDocumentCache: true });
        await doc.setAndSync(set as never);
      },
      after: () => projectOf(fyo, input.name),
      attach: () => call.attach(PROJECT, input.name),
      field: Object.keys(set)[0],
    });
    return {
      result: { project: await projectOf(fyo, input.name), changed: true, auditRecord },
      reference: { schemaName: PROJECT, name: input.name },
    };
  },
};

/* ------------------------------------------------------------------ */
/* list_dimensions                                                      */
/* ------------------------------------------------------------------ */

type CostCenterNode = CostCenterView & { children: CostCenterNode[] };

const listInput = s.object({
  includeDisabled: s.optional(s.boolean('Default true: disabled ones are listed, marked disabled.')),
});

export async function listDimensions(fyo: Fyo, includeDisabled = true) {
  const centres = ((await fyo.db.getAllRaw(COST_CENTER, {
    fields: ['name', 'parentCostCenter', 'isGroup', 'disabled'],
    orderBy: 'name',
    order: 'asc',
  })) as Raw[])
    .map(
      (r): CostCenterNode => ({
        name: r.name as string,
        parent: (r.parentCostCenter as string) || null,
        isGroup: Boolean(Number(r.isGroup)),
        disabled: Boolean(Number(r.disabled)),
        children: [],
      })
    )
    .filter((c) => includeDisabled || !c.disabled);
  const byName = new Map(centres.map((c) => [c.name, c]));
  const roots: CostCenterNode[] = [];
  for (const c of centres) {
    const parent = c.parent ? byName.get(c.parent) : undefined;
    if (parent) parent.children.push(c);
    else roots.push(c);
  }
  const projects = ((await fyo.db.getAllRaw(PROJECT, {
    fields: ['name', 'party', 'status', 'disabled'],
    orderBy: 'name',
    order: 'asc',
  })) as Raw[])
    .map(
      (r): ProjectView => ({
        name: r.name as string,
        party: (r.party as string) || null,
        status: r.status === 'closed' ? 'closed' : 'open',
        disabled: Boolean(Number(r.disabled)),
      })
    )
    .filter((p) => includeDisabled || !p.disabled);
  return { costCenters: roots, projects };
}

export const listDimensionsTool: ReadTool = {
  name: 'list_dimensions',
  kind: 'read',
  description:
    "#42: the cost centres, as a tree (top-level first, each with its `children`; `isGroup`, `disabled`), and the projects (`party`, `status` open or closed, `disabled`), by name. A line takes a centre that isn't a group or disabled, and a project that is open and not disabled. includeDisabled false leaves the disabled ones out (a disabled group's children are then listed at the top).",
  input: listInput,
  async run(ctx, input: InferShape<typeof listInput.shape>) {
    return listDimensions(ctx.fyo, input.includeDisabled ?? true);
  },
};
