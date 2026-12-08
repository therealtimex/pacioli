/**
 * #83 (lead r101, team/tools-dev/tools-task-r100-83-plan.md §2): which
 * RealTimeX workspace keeps a company's books.
 *
 * - One company, one workspace; one workspace, one company.
 * - Kept in the company's folder, 0600: `<data folder>/workspace.json` for
 *   `main`, `companies/<id>/workspace.json` for the others. It holds the
 *   workspace's slug, when and how it was bound: never a key, nor any part
 *   or digest of one. With `main` in memory (no data folder), in memory.
 * - Read from every folder but an archived one (unopened ones too, so
 *   their workspaces stay theirs) when the boot opens the folders, then
 *   kept here (verifier r75 note 2: a copied folder is logged at the boot,
 *   not at the first call). tools r122 (lead r121 S3): an archived company
 *   holds no workspace; archiving takes its file away (releaseWorkspace),
 *   and unarchiving doesn't bring a link back: the owner links it.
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
/**
 * companyFolders' ARCHIVED_FILE, the archived folder's marker. Not imported:
 * companyFolders imports this file (a test checks the two are the same).
 */
export const ARCHIVED_MARK = 'archived.json';
/** A workspace slug as Pacioli keeps it: lowercased, at most 100. */
export const WORKSPACE_SLUG = /^[a-z0-9][a-z0-9._-]{0,99}$/;

export type BoundBy = 'first_call' | 'owner';
export interface WorkspaceBinding {
  workspaceSlug: string;
  boundAt: string;
  boundBy: BoundBy;
  /**
   * lead r113 (Product/UX's P4 look, S4-3): linked as the only company left
   * set to that workspace when its tie ended (`boundBy` says whose act
   * ended it), at `boundAt`, not by its own call or Link. Absent otherwise.
   */
  settled?: true;
  /**
   * tools r124 (lead r122, Product/UX S3): the tie ended because the owner
   * archived this company (its id only; the page shows its name), so the
   * row says so. Only with `settled`.
   */
  settledByArchiveOf?: string;
}

/** companyFolders' COMPANY_ID (not imported, as ARCHIVED_MARK). */
const COMPANY_ID_SHAPE = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * The data folder (`main`'s file and `companies/` in it), or null with an
 * in-memory `main`. Set by the boot (companyFolders.ts), so this file
 * needs nothing from it.
 */
let dataDir: string | null = null;
/** companyId → binding; null until read. */
let bindings: Map<string, WorkspaceBinding> | null = null;
/**
 * #83 P4 (verifier r79 note 1, lead r112): workspace slug → the companies
 * whose folders name it from the same earliest time (a byte copy). None of
 * them is linked to it until the owner links one; read with the bindings.
 */
let contests = new Map<string, string[]>();
/**
 * Workspace slug → the companies whose folders name it but that aren't
 * linked to it (a copied folder's, and the contested ones). Their files go
 * when that workspace's link changes, so a restart can't link one of them
 * to it behind the owner's choice (a later link has a later time).
 */
let strays = new Map<string, Set<string>>();

/** The boot (and tests): the data folder; the bindings are read again. */
export function setWorkspaceDataDir(dir: string | null): void {
  dataDir = dir;
  bindings = null;
  contests = new Map();
  strays = new Map();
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
    ...(x.settled === true ? { settled: true as const } : {}),
    ...(x.settled === true &&
    typeof x.settledByArchiveOf === 'string' &&
    COMPANY_ID_SHAPE.test(x.settledByArchiveOf)
      ? { settledByArchiveOf: x.settledByArchiveOf }
      : {}),
  };
}

function loaded(): Map<string, WorkspaceBinding> {
  if (bindings) return bindings;
  const map = new Map<string, WorkspaceBinding>();
  contests = new Map();
  strays = new Map();
  if (dataDir) {
    const ids = [MAIN_COMPANY];
    const root = path.join(dataDir, 'companies');
    try {
      for (const id of fs.readdirSync(root).sort())
        if (
          id !== MAIN_COMPANY &&
          fs.statSync(path.join(root, id)).isDirectory() &&
          // tools r122 (lead r121 S3): an archived company holds none, even
          // if its file outlived the archive (a failed delete).
          !fs.existsSync(path.join(root, id, ARCHIVED_MARK))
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
    // Two folders naming one workspace (a copied folder): the one linked
    // first keeps it (core-dev r87 note 2: a copy's id may sort first). The
    // others are taken as linked to none, so that workspace's calls for them
    // are refused (workspace_has_company) until the owner unlinks one.
    // Equal earliest times (a byte copy, or two unreadable times) link
    // neither (verifier r79 note 1, lead r112): id order would pick one by
    // chance, so the owner chooses (Link on Companies).
    const time = (b: WorkspaceBinding) => {
      const t = Date.parse(b.boundAt);
      return Number.isNaN(t) ? Infinity : t;
    };
    const bySlug = new Map<string, [string, WorkspaceBinding][]>();
    for (const e of read) {
      const list = bySlug.get(e[1].workspaceSlug) ?? [];
      list.push(e);
      bySlug.set(e[1].workspaceSlug, list);
    }
    for (const [slug, list] of bySlug) {
      if (list.length === 1) {
        map.set(list[0][0], list[0][1]);
        continue;
      }
      const first = Math.min(...list.map(([, b]) => time(b)));
      const firsts = list
        .filter(([, b]) => time(b) === first)
        .map(([id]) => id);
      if (firsts.length > 1) {
        contests.set(slug, firsts);
        console.error(
          `[pacioli] companies ${firsts.join(
            ' and '
          )} name workspace ${slug} in their ${WORKSPACE_FILE} from the same time, so neither is linked to it: the owner links one on Companies`
        );
      } else map.set(firsts[0], list.find(([id]) => id === firsts[0])![1]);
      for (const [id] of list) if (!map.has(id)) strayOf(slug).add(id);
      for (const [id] of list) {
        if (firsts.includes(id)) continue;
        const why =
          firsts.length > 1
            ? `which companies ${firsts.join(
                ' and '
              )} name from an earlier time`
            : `which ${firsts[0]} was linked to first`;
        console.error(
          `[pacioli] company ${id}'s ${WORKSPACE_FILE} names workspace ${slug}, ${why}: ${id} is taken as linked to none`
        );
      }
    }
  }
  bindings = map;
  return map;
}

function strayOf(slug: string): Set<string> {
  let set = strays.get(slug);
  if (!set) strays.set(slug, (set = new Set()));
  return set;
}

/**
 * The company's folder no longer names `slug` (its file was rewritten or
 * deleted): it leaves that workspace's strays and its contest.
 *
 * With `settle` (it was linked elsewhere, by the owner or its first call),
 * a contest left with one company ends: that one is linked to the
 * workspace from its own file, as a restart would link it, and it's logged
 * (verifier-2 r78: refused until a restart and linked after it, with no
 * act between, was wrong). Without `settle` (the files are being removed
 * for a link to that workspace), the contest just ends.
 */
function forget(
  companyId: string,
  slug: string,
  settle: BoundBy | false = false,
  why = 'was linked to another workspace',
  archived = false
): void {
  strays.get(slug)?.delete(companyId);
  const c = contests.get(slug);
  if (!c?.includes(companyId)) return;
  const rest = c.filter((x) => x !== companyId);
  if (rest.length > 1) {
    contests.set(slug, rest);
    return;
  }
  contests.delete(slug);
  if (!settle || rest.length !== 1 || !bindings) return;
  const last = rest[0];
  const file = fileOf(last);
  const b = file ? readBinding(file) : null;
  if (!b || b.workspaceSlug !== slug) return;
  // lead r113 (S4-3): its link is this act's, now, as the one left (not
  // the copied file's time and way); written, so a restart reads the same.
  const settled: WorkspaceBinding = {
    workspaceSlug: slug,
    boundAt: new Date().toISOString(),
    boundBy: settle,
    settled: true,
    // tools r124 (lead r122 S3): the row names the archived company.
    ...(archived ? { settledByArchiveOf: companyId } : {}),
  };
  // tools r115 (verifier-2 r80 note 3): the log says the link is this
  // act's, now, as S4-3 does; or, when the write failed, the file's.
  let how = `now, as the only company left (written to its ${WORKSPACE_FILE})`;
  try {
    writeFile(file as string, `${JSON.stringify(settled, null, 2)}\n`);
    bindings.set(last, settled);
  } catch (e) {
    how = `from its ${WORKSPACE_FILE} as it was`;
    console.error(
      `[pacioli] company ${last}'s ${WORKSPACE_FILE} can't be written (${
        (e as Error).message
      }): it is linked to workspace ${slug} from its file as it was`
    );
    bindings.set(last, b);
  }
  strays.get(slug)?.delete(last);
  console.log(
    `[pacioli] company ${companyId} ${why}, so company ${last}, set to workspace ${slug} from the same time, is linked to it ${how}`
  );
}

/** Every stray file naming `slug` but `except`'s goes; throws on the first failed delete. */
function clearStrays(slug: string, except: string): void {
  for (const id of [...(strays.get(slug) ?? [])]) {
    if (id === except) continue;
    const file = fileOf(id);
    if (file) fs.rmSync(file, { force: true });
    console.log(
      `[pacioli] company ${id}'s ${WORKSPACE_FILE} named workspace ${slug}, which it wasn't linked to: removed as that workspace's link changed`
    );
    forget(id, slug);
  }
  contests.delete(slug);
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

/**
 * #83 P4: the companies whose folders name the workspace from the same
 * earliest time, none of them linked to it (the owner links one), or null.
 */
export function workspaceContest(slug: string): readonly string[] | null {
  loaded();
  return contests.get(slug) ?? null;
}

/** #83 P4: the contest the company is in (its workspace, the others), or null. */
export function contestOf(
  companyId: string
): { workspaceSlug: string; with: string[] } | null {
  loaded();
  for (const [slug, ids] of contests)
    if (ids.includes(companyId))
      return {
        workspaceSlug: slug,
        with: ids.filter((x) => x !== companyId),
      };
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
 * Binds the company to the workspace: other folders' stray files naming it
 * first (#83 P4, so a restart keeps this link), then the file, then here,
 * so a failed delete or write binds nothing. Throws on either.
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
  const map = loaded();
  clearStrays(slug, companyId);
  const file = fileOf(companyId);
  if (file) writeFile(file, `${JSON.stringify(b, null, 2)}\n`);
  for (const [other, set] of [...strays])
    if (set.has(companyId)) forget(companyId, other, boundBy);
  map.set(companyId, b);
  return b;
}

/**
 * Unbinds the company (the file goes). Throws on a failed delete. Other
 * folders' stray files naming that workspace go too (#83 P4), or a restart
 * would link one of them; a failed one is logged, the unlink stands.
 */
export function unbindWorkspace(companyId: string): WorkspaceBinding | null {
  const was = bindingOf(companyId);
  const file = fileOf(companyId);
  if (file) fs.rmSync(file, { force: true });
  loaded().delete(companyId);
  for (const [other, set] of [...strays])
    if (set.has(companyId)) forget(companyId, other);
  if (was)
    try {
      clearStrays(was.workspaceSlug, companyId);
    } catch (e) {
      console.error(
        `[pacioli] a stray ${WORKSPACE_FILE} naming workspace ${
          was.workspaceSlug
        } can't be removed (${
          (e as Error).message
        }): a restart may link its company to that workspace`
      );
    }
  return was;
}

/**
 * tools r122 (lead r121 S3): the company was archived, so it holds no
 * workspace. Its file goes (throws on a failed delete; the archive stands
 * and the boot skips an archived folder anyway).
 * - Linked: the workspace is free, and other folders' stray files naming it
 *   go too, as at an unlink (a restart would link one of them).
 * - In a tie: it leaves it. A tie of two ends: the one left is linked to the
 *   workspace now, by the owner's act, as the only company left set to it,
 *   as when the owner links the other elsewhere (forget()). Its alert isn't
 *   closed: a tied refusal from before reads in the past (settledAt), as
 *   after the other company's first call.
 * Returns what it held and the company linked as the one left, if any.
 */
export function releaseWorkspace(companyId: string): {
  released: WorkspaceBinding | null;
  settled: string | null;
  fileKept: boolean;
} {
  const was = bindingOf(companyId);
  const tie = contestOf(companyId);
  const file = fileOf(companyId);
  // tools r123 (verifier-2 r85 note 1): out of memory first, so a file
  // that can't be removed doesn't keep the workspace held until a restart
  // (the boot skips an archived folder, and unarchiving removes the file).
  loaded().delete(companyId);
  for (const [slug, set] of [...strays])
    if (set.has(companyId))
      forget(companyId, slug, 'owner', 'was archived', true);
  if (was)
    try {
      clearStrays(was.workspaceSlug, companyId);
    } catch (e) {
      console.error(
        `[pacioli] a stray ${WORKSPACE_FILE} naming workspace ${
          was.workspaceSlug
        } can't be removed (${
          (e as Error).message
        }): a restart may link its company to that workspace`
      );
    }
  const left = tie?.with.length === 1 ? tie.with[0] : null;
  const leftLink = left ? bindingOf(left) : null;
  const settled =
    left &&
    leftLink?.settled === true &&
    leftLink.workspaceSlug === tie?.workspaceSlug
      ? left
      : null;
  let fileKept = false;
  if (file)
    try {
      fs.rmSync(file, { force: true });
    } catch (e) {
      fileKept = true;
      console.error(
        `[pacioli] company ${companyId} was archived, but its ${WORKSPACE_FILE} can't be removed (${
          (e as Error).message
        }): it holds no workspace while archived; unarchiving removes it`
      );
    }
  if (was || tie)
    console.log(
      `[pacioli] company ${companyId} was archived: it holds no workspace now${
        was ? ` (it was linked to ${was.workspaceSlug})` : ''
      }`
    );
  return { released: was, settled, fileKept };
}
