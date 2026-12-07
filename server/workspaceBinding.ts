/**
 * #83 (lead r101, team/tools-dev/tools-task-r100-83-plan.md §2): which
 * RealTimeX workspace keeps a company's books.
 *
 * - One company, one workspace; one workspace, one company.
 * - Kept in the company's folder, 0600: `<data folder>/workspace.json` for
 *   `main`, `companies/<id>/workspace.json` for the others. It holds the
 *   workspace's slug, when and how it was bound: never a key, nor any part
 *   or digest of one. With `main` in memory (no data folder), in memory.
 * - Read from every folder (archived and unopened ones too, so their
 *   workspaces stay theirs) when the boot opens the folders, then kept
 *   here (verifier r75 note 2: a copied folder is logged at the boot, not
 *   at the first call).
 * - The agent says where it calls from with `X-Pacioli-Workspace`. The key
 *   is the boundary (one per company, its secret scoped to one workspace);
 *   the header catches a key in the wrong workspace, as X-Pacioli-Company
 *   catches a wrong company id. resolveCompany checks it (companies.ts).
 * - Binding runs inside resolveCompany, synchronously, so two first calls
 *   can't both bind: the second sees the first's binding.
 */
/* eslint-disable no-console */
import { randomBytes } from 'crypto';
import fs from 'fs';
import path from 'path';
import { MAIN_COMPANY } from '../agent-tools/companyContext';

export const WORKSPACE_FILE = 'workspace.json';
/** A workspace slug as Pacioli keeps it: lowercased, at most 100. */
export const WORKSPACE_SLUG = /^[a-z0-9][a-z0-9._-]{0,99}$/;

export type BoundBy = 'first_call' | 'owner';
export interface WorkspaceBinding {
  workspaceSlug: string;
  boundAt: string;
  boundBy: BoundBy;
}

/**
 * The data folder (`main`'s file and `companies/` in it), or null with an
 * in-memory `main`. Set by the boot (companyFolders.ts), so this file
 * needs nothing from it.
 */
let dataDir: string | null = null;
/** companyId → binding; null until read. */
let bindings: Map<string, WorkspaceBinding> | null = null;

/** The boot (and tests): the data folder; the bindings are read again. */
export function setWorkspaceDataDir(dir: string | null): void {
  dataDir = dir;
  bindings = null;
}

/** A header's value as a slug, or null when it isn't one. */
export function workspaceSlugOf(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().toLowerCase();
  return WORKSPACE_SLUG.test(v) ? v : null;
}

function fileOf(companyId: string): string | null {
  if (!dataDir) return null;
  return companyId === MAIN_COMPANY
    ? path.join(dataDir, WORKSPACE_FILE)
    : path.join(dataDir, 'companies', companyId, WORKSPACE_FILE);
}

function readBinding(file: string): WorkspaceBinding | null {
  let x: Partial<WorkspaceBinding>;
  try {
    x = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<WorkspaceBinding>;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      console.error(
        `[pacioli] ${file} can't be read (${
          (e as Error).message
        }): its company is taken as bound to no workspace until it's fixed`
      );
    return null;
  }
  const slug = workspaceSlugOf(x?.workspaceSlug);
  if (!slug || x.workspaceSlug !== slug) {
    console.error(
      `[pacioli] ${file} names no workspace slug: its company is taken as bound to no workspace until it's fixed`
    );
    return null;
  }
  return {
    workspaceSlug: slug,
    boundAt: typeof x.boundAt === 'string' ? x.boundAt : '',
    boundBy: x.boundBy === 'owner' ? 'owner' : 'first_call',
  };
}

function loaded(): Map<string, WorkspaceBinding> {
  if (bindings) return bindings;
  const map = new Map<string, WorkspaceBinding>();
  if (dataDir) {
    const ids = [MAIN_COMPANY];
    const root = path.join(dataDir, 'companies');
    try {
      for (const id of fs.readdirSync(root).sort())
        if (
          id !== MAIN_COMPANY &&
          fs.statSync(path.join(root, id)).isDirectory()
        )
          ids.push(id);
    } catch {
      // no companies/ yet
    }
    const read: [string, WorkspaceBinding][] = [];
    for (const id of ids) {
      const b = readBinding(fileOf(id) as string);
      if (b) read.push([id, b]);
    }
    // Two folders naming one workspace (a copied folder): the one bound
    // first keeps it (core-dev r87 note 2: a copy's id may sort first), id
    // order only between equal or unreadable times. The other is taken as
    // unbound, so that workspace's calls for it are refused
    // (workspace_has_company) until the owner unbinds one of them.
    const time = (b: WorkspaceBinding) => {
      const t = Date.parse(b.boundAt);
      return Number.isNaN(t) ? Infinity : t;
    };
    read.sort(([, x], [, y]) => time(x) - time(y) || 0);
    for (const [id, b] of read) {
      const holder = [...map].find(
        ([, o]) => o.workspaceSlug === b.workspaceSlug
      );
      if (holder) {
        // verifier r78 note 1: a byte copy has the same time; say so.
        const why =
          time(holder[1]) === time(b)
            ? `both name it from the same time, and ${holder[0]} comes first by id`
            : `which ${holder[0]} was bound to first`;
        console.error(
          `[pacioli] company ${id}'s ${WORKSPACE_FILE} names company ${holder[0]}'s workspace, ${why}: ${id} is taken as bound to none`
        );
        continue;
      }
      map.set(id, b);
    }
  }
  bindings = map;
  return map;
}

/** The boot: read every folder's binding now (and log a copied one). */
export function loadWorkspaceBindings(): void {
  loaded();
}

/** The company's binding, or null. */
export function bindingOf(companyId: string): WorkspaceBinding | null {
  return loaded().get(companyId) ?? null;
}

/** The company bound to the workspace, or null. */
export function companyBoundTo(slug: string): string | null {
  for (const [id, b] of loaded()) if (b.workspaceSlug === slug) return id;
  return null;
}

/** Write-then-rename, 0600; the folder must exist. */
function writeFile(file: string, text: string): void {
  const tmp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, text, { flag: 'wx', mode: 0o600 });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

/**
 * Binds the company to the workspace: the file first, then here, so a
 * failed write binds nothing. Throws on a failed write.
 */
export function bindWorkspace(
  companyId: string,
  slug: string,
  boundBy: BoundBy,
  at = new Date()
): WorkspaceBinding {
  const b: WorkspaceBinding = {
    workspaceSlug: slug,
    boundAt: at.toISOString(),
    boundBy,
  };
  const file = fileOf(companyId);
  if (file) writeFile(file, `${JSON.stringify(b, null, 2)}\n`);
  loaded().set(companyId, b);
  return b;
}

/** Unbinds the company (the file goes). Throws on a failed delete. */
export function unbindWorkspace(companyId: string): WorkspaceBinding | null {
  const was = bindingOf(companyId);
  const file = fileOf(companyId);
  if (file) fs.rmSync(file, { force: true });
  loaded().delete(companyId);
  return was;
}
