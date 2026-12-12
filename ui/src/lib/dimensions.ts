/**
 * #42 P4 step 2: cost centres and projects, read-only (lead r76: the agent
 * creates and edits them through its tools). The view (`GET
 * /api/view/dimensions`, agent-dev's r120) gives the cost centres flat, a
 * group before its children, each naming its `parentCostCenter` (`isGroup`,
 * `disabled`), and the projects (`party`, `status`, `disabled`). A tree
 * (list_dimensions' `children`) is read the same.
 * A line takes a centre that isn't a group or disabled, and a project that
 * is open and not disabled. No Vue, no DOM.
 */

export interface CostCenterNode {
  name: string;
  parent: string | null;
  isGroup: boolean;
  disabled: boolean;
  children: CostCenterNode[];
}

export interface ProjectRow {
  name: string;
  party: string | null;
  status: 'open' | 'closed' | string;
  disabled: boolean;
}

export interface Dimensions {
  costCenters: CostCenterNode[];
  projects: ProjectRow[];
}

type Raw = Record<string, unknown>;
const text = (v: unknown) =>
  typeof v === 'string' && v.trim() ? v.trim() : null;

/** The view's answer, as a tree and a list, whatever its nesting. */
export function readDimensions(payload: unknown): Dimensions {
  const p = (payload ?? {}) as Raw;
  const d = (p.dimensions as Raw | undefined) ?? p;
  // Every centre, flattened: a node's children name it as their parent.
  const flat: CostCenterNode[] = [];
  const walk = (rows: unknown, parent: string | null) => {
    for (const r of Array.isArray(rows) ? (rows as Raw[]) : []) {
      const name = text(r.name);
      if (!name) continue;
      flat.push({
        name,
        parent: text(r.parent) ?? text(r.parentCostCenter) ?? parent,
        isGroup: Boolean(r.isGroup),
        disabled: Boolean(r.disabled),
        children: [],
      });
      walk(r.children, name);
    }
  };
  walk(d.costCenters, null);
  const byName = new Map(flat.map((c) => [c.name, c]));
  const roots: CostCenterNode[] = [];
  for (const c of flat) {
    const parent = c.parent ? byName.get(c.parent) : undefined;
    if (parent && parent !== c) parent.children.push(c);
    else roots.push(c);
  }
  const byNameOrder = (a: { name: string }, b: { name: string }) =>
    a.name.localeCompare(b.name);
  const sort = (nodes: CostCenterNode[]) => {
    nodes.sort(byNameOrder);
    nodes.forEach((n) => sort(n.children));
  };
  sort(roots);
  const projects = (Array.isArray(d.projects) ? (d.projects as Raw[]) : [])
    .filter((r) => text(r.name))
    .map((r) => ({
      name: text(r.name)!,
      party: text(r.party),
      status: text(r.status) ?? 'open',
      disabled: Boolean(r.disabled),
    }))
    .sort(byNameOrder);
  return { costCenters: roots, projects };
}

/** The tree in display order, each with its depth (for indentation). */
export function treeRows(
  roots: CostCenterNode[]
): { node: CostCenterNode; depth: number }[] {
  const out: { node: CostCenterNode; depth: number }[] = [];
  const walk = (nodes: CostCenterNode[], depth: number) => {
    for (const n of nodes) {
      out.push({ node: n, depth });
      walk(n.children, depth + 1);
    }
  };
  walk(roots, 0);
  return out;
}

/** Whether a line can take this centre: not a group, not disabled. */
export const postable = (c: CostCenterNode) => !c.isGroup && !c.disabled;
/** Whether a line can take this project: open, not disabled. */
export const usableProject = (p: ProjectRow) =>
  p.status === 'open' && !p.disabled;

/**
 * #42 P4 step 3 (lead r81): what a draft line's pickers offer: the cost
 * centres a line can take (enabled leaves, in the tree's order) and the
 * open, enabled projects. Groups and disabled or closed ones are never
 * offered; the core still judges at save.
 */
export function pickerOptions(d: Dimensions): {
  costCenters: string[];
  projects: string[];
} {
  return {
    costCenters: treeRows(d.costCenters)
      .map((r) => r.node)
      .filter(postable)
      .map((c) => c.name),
    projects: d.projects.filter(usableProject).map((p) => p.name),
  };
}

/**
 * The core's dimension refusals (models/baseModels/CostCenter/dimensions.ts
 * DimensionError codes, in `details.reason` on the line's own field), in
 * words. Pinned in testApprovalUi to the core's code.
 */
export const DIMENSION_REFUSALS: Record<string, string> = {
  COST_CENTER_GROUP: 'dims.refused.group',
  COST_CENTER_DISABLED: 'dims.refused.disabled',
  PROJECT_CLOSED: 'dims.refused.projectClosed',
  PROJECT_DISABLED: 'dims.refused.projectDisabled',
  DIMENSION_ON_BALANCE_SHEET: 'dims.refused.balanceSheet',
  // issue 104 P2 (core2 r178): an association's reserve spending names its
  // component (the project field, labelled Component on that chart).
  COMPONENT_REQUIRED: 'dims.refused.componentRequired',
  DIMENSION_IN_USE: 'dims.refused.inUse',
  // Lead r88 (core-dev-2's r86, a8885085): no such centre or project; an
  // item's or account's default centre that's unknown, a group or disabled.
  COST_CENTER_UNKNOWN: 'dims.refused.unknown',
  PROJECT_UNKNOWN: 'dims.refused.projectUnknown',
  DEFAULT_COST_CENTER_UNKNOWN: 'dims.refused.defaultUnknown',
  DEFAULT_COST_CENTER_GROUP: 'dims.refused.defaultGroup',
  DEFAULT_COST_CENTER_DISABLED: 'dims.refused.defaultDisabled',
};

export const dimensionRefusalKey = (code: unknown) =>
  (typeof code === 'string' && DIMENSION_REFUSALS[code]) || null;

/* ------------------------------------------------------------------ */
/* #42 P4 step 4: the P&L and GL filters                                */
/* ------------------------------------------------------------------ */

/**
 * A report's dimension filter as the views take it: a cost centre (a group
 * takes the centres under it) and/or a project, or `unassigned` for the
 * rows without one (a query can't say null; only one, and not with a name
 * of the same).
 */
export interface DimensionQuery {
  costCenter?: string;
  project?: string;
  unassigned?: 'costCenter' | 'project';
}
export type Dim = 'costCenter' | 'project';

/** The filter in a page's address (route.query), made consistent. */
export function dimensionQuery(query: Record<string, unknown>): DimensionQuery {
  const str = (k: string) =>
    typeof query[k] === 'string' && (query[k] as string).trim()
      ? (query[k] as string).trim()
      : undefined;
  const out: DimensionQuery = {};
  const cc = str('costCenter');
  const pj = str('project');
  if (cc) out.costCenter = cc;
  if (pj) out.project = pj;
  const u = str('unassigned');
  if ((u === 'costCenter' || u === 'project') && !out[u]) out.unassigned = u;
  return out;
}

/** A filter select's value: '' (all), '@none' (none set), '=name'. */
export function dimensionSelectValue(q: DimensionQuery, dim: Dim): string {
  if (q.unassigned === dim) return '@none';
  const name = q[dim];
  return name ? `=${name}` : '';
}

/**
 * The filter with one select changed. "None set" on one clears it on the
 * other (the views take one `unassigned`).
 */
export function withDimensionSelect(
  q: DimensionQuery,
  dim: Dim,
  value: string
): DimensionQuery {
  const out: DimensionQuery = { ...q };
  delete out[dim];
  if (out.unassigned === dim) delete out.unassigned;
  if (value === '@none') out.unassigned = dim;
  else if (value.startsWith('=') && value.length > 1) out[dim] = value.slice(1);
  return out;
}

/**
 * What a report filter offers: every cost centre (groups and disabled ones
 * too: their history is still reported), in the tree's order with its
 * depth; every project.
 */
export function filterOptions(d: Dimensions): {
  costCenters: {
    name: string;
    depth: number;
    isGroup: boolean;
    disabled: boolean;
  }[];
  projects: { name: string; disabled: boolean; status: string }[];
} {
  return {
    costCenters: treeRows(d.costCenters).map((r) => ({
      name: r.node.name,
      depth: r.depth,
      isGroup: r.node.isGroup,
      disabled: r.node.disabled,
    })),
    projects: d.projects.map((p) => ({
      name: p.name,
      disabled: p.disabled,
      status: p.status,
    })),
  };
}
