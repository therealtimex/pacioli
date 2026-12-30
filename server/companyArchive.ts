/**
 * #64 (lead tools-task r64/r65, team/tools-dev/plan-64.md): the owner
 * archives, unarchives and renames a further company, and reveals its
 * approver token. Owner-only (the routes check); every action is recorded
 * in `main`'s ApproverAction log, as company creation now is.
 *
 * - Archive never deletes: the company stops opening, and its folder,
 *   file, tokens and backups stay. A marker file in the folder says so
 *   (companyFolders.ts). Its tokens are refused (401) whatever the number
 *   of open companies.
 * - It refuses while the company has approved work not yet posted, naming
 *   it: a Human's decision that hasn't taken effect isn't frozen silently.
 * - Unarchive backs the file up as the launcher would, then opens it.
 * - Rename changes the company's display name (AccountingSettings) only,
 *   never its id or folder. `main` can be renamed, not archived.
 */
import fs from 'fs';
import type { Fyo } from 'fyo';
import path from 'path';
import {
  CompanyContext,
  MAIN_COMPANY,
  runInCompany,
} from '../agent-tools/companyContext';
import { agentKeyNeed, AgentKeyNeed } from '../agent-tools/agentKeyAlways';
import { actTime, ifQueueIsFree, serialized } from '../agent-tools/invoke';
import { noteEnd } from '../agent-tools/ledgerEnd';
import { recordApproverAction } from '../agent-tools/selfApproval';
import { WhatIfFileError, whatIfEvidenceOf } from '../agent-tools/whatif/check';
import { CutUpdateError, refuseCutUpdate } from '../backend/database/cutUpdate';
import {
  NewerFileError,
  refuseNewerFile,
} from '../backend/database/neededVersion';
import {
  clearRefusedTokens,
  companies,
  CompanyError,
  companyById,
  mainCompany,
  maxOpenCompanies,
  registerCompany,
  setRefusedTokens,
  unregisterCompany,
} from './companies';
import {
  ARCHIVED_FILE,
  COMPANY_FILE,
  folderOf,
  foldersSharingTokens,
  isArchived,
  openCompanyFolder,
  readCompanyTokens,
  replaceAgentToken,
  setArchived,
} from './companyFolders';
import {
  bindingOf,
  bindWorkspace,
  releaseWorkspace,
  companyBoundTo,
  unbindWorkspace,
  WORKSPACE_FILE,
  WorkspaceBinding,
  contestOf,
  workspaceContest,
  workspaceSlugOf,
} from './workspaceBinding';
import { closeWorkspaceAlert } from './agentRefusals';
import { setCoreCompanyName } from './core';
import { companyInFlight } from './http';
import { companyCard, readAtOpening } from './lastRead';

/** An act that has gone on for so long is no quick one. */
const LONG_ACT_MS = 1000;

/** Who acts, as the owner's request gives it. */
export interface OwnerAct {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

/** Records an owner action in main's ApproverAction log. */
export async function auditOwner(
  action: string,
  who: OwnerAct,
  detail: Record<string, unknown>
): Promise<string> {
  const fyo = mainCompany().fyo();
  if (!fyo)
    throw new CompanyError(
      503,
      'core_not_ready',
      'The company file is still opening; retry shortly'
    );
  return recordApproverAction(fyo, {
    action,
    approverId: who.approverId,
    approverKind: who.approverKind,
    reason: who.reason,
    detail,
  });
}

/**
 * #83 (core-dev r87 note 4): record an owner act that has already happened
 * (a key replaced, a workspace linked). If the record fails, the answer
 * says what was done, so the owner isn't left guessing; never with a key.
 */
async function recordDone(
  action: string,
  who: OwnerAct,
  detail: Record<string, unknown>,
  done: string
): Promise<void> {
  try {
    await auditOwner(action, who, detail);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] ${action} for company ${String(
        detail.id
      )} done but not recorded: ${(e as Error).message}`
    );
    throw new CompanyError(
      500,
      'owner_act_not_recorded',
      `${done}, but Pacioli couldn't record it in main's log (the server log says why)`
    );
  }
}

async function companyName(fyo: Fyo): Promise<string | null> {
  return (
    ((await fyo.getValue('AccountingSettings', 'companyName')) as
      | string
      | undefined) ?? null
  );
}

/** Approved work not yet posted: approvals, and approved batches with items left. */
export async function pendingWork(
  fyo: Fyo
): Promise<{ approvals: string[]; batches: string[] }> {
  const approvals = (
    (await fyo.db.getAllRaw('AgentApproval', {
      fields: ['name', 'consumedAt'],
      filters: { status: 'approved' },
    })) as { name: string; consumedAt?: string | null }[]
  )
    .filter((a) => !a.consumedAt)
    .map((a) => a.name)
    .sort();
  const approvedBatches = (
    (await fyo.db.getAllRaw('AgentApprovalBatch', {
      fields: ['name'],
      filters: { status: 'approved' },
    })) as { name: string }[]
  ).map((b) => b.name);
  const batches: string[] = [];
  for (const batch of approvedBatches) {
    const items = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
      fields: ['consumedAt'],
      filters: { batch },
    })) as { consumedAt?: string | null }[];
    if (items.some((i) => !i.consumedAt)) batches.push(batch);
  }
  return { approvals, batches: batches.sort() };
}

let waitMs = 30_000;
/** For tests: how long archive waits for the company's requests. */
export function setArchiveWaitMs(ms: number): void {
  waitMs = ms;
}

/** The app root whose build record a backup names (tests set a scratch one). */
let appRoot = path.resolve(__dirname, '..');
export function setBackupAppRoot(dir: string): void {
  appRoot = dir;
}

function known(id: string): CompanyContext {
  if (id === MAIN_COMPANY)
    throw new CompanyError(
      400,
      'main_not_archivable',
      "main, the installation's own company, is never archived"
    );
  const company = companyById(id);
  if (company) return company;
  if (isArchived(id))
    throw new CompanyError(
      409,
      'company_archived',
      `Company ${id} is archived`
    );
  throw new CompanyError(404, 'company_not_found', `No company ${id}`);
}

export async function archiveCompany(
  id: string,
  who: OwnerAct
): Promise<{
  id: string;
  name: string | null;
  archivedAt: string;
  /**
   * tools r124 (lead r122 S3): it was in a tie of two, so the one left is
   * linked to that workspace now (as Link's answer carries it).
   */
  settled?: { id: string; workspace: WorkspaceBinding };
}> {
  const company = known(id);
  const fyo = company.fyo();
  if (!fyo)
    throw new CompanyError(
      503,
      'core_not_ready',
      `Company ${id}'s file is still opening; retry shortly`
    );
  // Issue 303: this is an act of main's, so it never waits for another
  // company's queue: it looks now only if that is free, and in any case once
  // the requests let in before have ended.
  const busy = () =>
    new CompanyError(
      409,
      'company_busy',
      `Company ${id} still has requests in progress; try again. Nothing was changed.`
    );
  const seen = await runInCompany(company, () =>
    ifQueueIsFree(() => pendingWork(fyo))
  );
  // A long one: nobody would reach the company while this waits for it.
  if (!seen && actTime(id) > LONG_ACT_MS) throw busy();
  const pendingNow = seen ?? { approvals: [], batches: [] };
  if (pendingNow.approvals.length || pendingNow.batches.length)
    throw new CompanyError(
      409,
      'company_has_pending',
      `Company ${id} has approved work not yet posted: ${[
        ...pendingNow.approvals,
        ...pendingNow.batches,
      ].join(
        ', '
      )}. Post it, or let it lapse, before archiving; nothing was changed.`,
      pendingNow
    );

  // Out of the registry first: from here its tokens are refused, and the
  // requests already let in are counted (http.ts) until they are answered.
  unregisterCompany(id);
  setRefusedTokens(id, [company.approverToken(), company.agentToken()]);
  const until = Date.now() + waitMs;
  while (companyInFlight(id) > 0 && Date.now() < until)
    await new Promise((r) => setTimeout(r, 25));
  const putBack = () => {
    clearRefusedTokens(id);
    registerCompany(company);
  };
  if (companyInFlight(id) > 0) {
    putBack();
    throw busy();
  }
  // verifier-2 r54 note 1 (lead r67): a request let in before the company
  // left the registry may have decided something while we waited. Asked
  // again now that none can come in; anything pending puts it back.
  // Closed in the same act: nothing of the server's own (an e-invoice being
  // sent) comes in between.
  let closing: { error: unknown } | null = null;
  let name: string | null = null;
  const pendingLate = await runInCompany(company, () =>
    ifQueueIsFree(async () => {
      const pending = await pendingWork(fyo);
      name = await companyName(fyo);
      if (!pending.approvals.length && !pending.batches.length) {
        await noteEnd(fyo, { safely: true });
        await fyo.close().catch((error: unknown) => (closing = { error }));
      }
      return pending;
    })
  );
  if (!pendingLate) {
    putBack();
    throw busy();
  }
  if (pendingLate.approvals.length || pendingLate.batches.length) {
    putBack();
    throw new CompanyError(
      409,
      'company_has_pending',
      `Company ${id} has approved work not yet posted: ${[
        ...pendingLate.approvals,
        ...pendingLate.batches,
      ].join(
        ', '
      )}. It was decided while the archive waited; post it, or let it lapse, before archiving. Nothing was changed.`,
      pendingLate
    );
  }
  // lead r68 item 4: from here the company is out of the registry and
  // its tokens refused. If closing or the marker fails it stays so (fail
  // closed), and a restart reopens it: no marker was written.
  const archivedAt = new Date().toISOString();
  try {
    if (closing) throw (closing as { error: unknown }).error;
    fs.writeFileSync(
      path.join(folderOf(id), ARCHIVED_FILE),
      JSON.stringify(
        { archivedAt, by: who.approverId, reason: who.reason, name },
        null,
        2
      ) + '\n',
      { flag: 'wx', mode: 0o600 }
    );
  } catch (e) {
    throw new CompanyError(
      500,
      'archive_failed',
      `Company ${id} was closed to be archived, but archiving failed (${
        (e as Error).message
      }). It stays closed and its tokens refused; restart Pacioli to reopen it.`
    );
  }
  setArchived({ id, name, archivedAt });
  // tools r122 (lead r121 S3): an archived company holds no workspace. If
  // it was in a tie of two, the one left is linked to it now (its alert
  // stays, in the past tense). A failed delete is logged there and the
  // workspace is free all the same; the archive stands, and the boot skips
  // an archived folder's file anyway.
  let released: ReturnType<typeof releaseWorkspace> = {
    released: null,
    settled: null,
    fileKept: false,
  };
  try {
    released = releaseWorkspace(id);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] company ${id} was archived, but freeing its workspace failed (${
        (e as Error).message
      }): it holds no workspace while archived; unarchiving removes its workspace.json`
    );
  }
  await auditOwner('company_archive', who, {
    id,
    name,
    archivedAt,
    workspaceReleased: released.released?.workspaceSlug ?? null,
    workspaceSettled: released.settled,
    workspaceFileKept: released.fileKept,
  });
  const settledLink = released.settled ? bindingOf(released.settled) : null;
  return settledLink
    ? {
        id,
        name,
        archivedAt,
        settled: { id: released.settled as string, workspace: settledLink },
      }
    : { id, name, archivedAt };
}

export async function unarchiveCompany(
  id: string,
  who: OwnerAct
): Promise<{
  company: { id: string; name: string | null };
  backup: { backup: string | null; reason: string };
  /** Issue 363: whether its agents need their key now, and why. */
  key: AgentKeyNeed;
}> {
  if (!isArchived(id)) {
    if (id === MAIN_COMPANY || companyById(id))
      throw new CompanyError(
        409,
        'company_not_archived',
        `Company ${id} is not archived`
      );
    throw new CompanyError(404, 'company_not_found', `No company ${id}`);
  }
  if (companies().length >= maxOpenCompanies())
    throw new CompanyError(
      503,
      'company_limit',
      `At most ${maxOpenCompanies()} companies are open at once (PACIOLI_MAX_OPEN_COMPANIES)`
    );
  const { approver, agent } = readCompanyTokens(id);
  if (!approver || !agent)
    throw new CompanyError(
      409,
      'incomplete',
      `Company ${id}'s folder is missing a token; nothing was opened`
    );
  // agent-dev r107 (lead r73): while folders share a token, none of them
  // opens (the boot's rule): unarchive must not pick one, perhaps the stale
  // copy. Asked before the backup, so a refusal changes nothing.
  const sharing = foldersSharingTokens(id);
  if (sharing.length)
    throw new CompanyError(
      409,
      'duplicate_tokens',
      `Company ${id}'s tokens are also in ${sharing
        .map((o) => (companyById(o) ? `company ${o}` : `folder ${o}`))
        .join(
          ', '
        )}; nothing was opened. Move the copy aside, then unarchive ${id} again`
    );
  const dir = folderOf(id);
  // Issue 234: a what-if copy in its place is refused before anything is
  // backed up or changed (a backup never holds a copy).
  const evidence = whatIfEvidenceOf(path.join(dir, COMPANY_FILE));
  if (evidence) {
    const refused = new WhatIfFileError(path.join(dir, COMPANY_FILE), evidence);
    throw new CompanyError(
      409,
      'whatif_copy',
      `Company ${id} was not opened: ${refused.message} Then unarchive ${id} again.`,
      refused.details
    );
  }
  try {
    refuseNewerFile(path.join(dir, COMPANY_FILE));
    refuseCutUpdate(path.join(dir, COMPANY_FILE));
  } catch (e) {
    if (!(e instanceof NewerFileError || e instanceof CutUpdateError)) throw e;
    throw new CompanyError(409, e.shownAs, e.message, e.details);
  }
  // tools r122 (lead r121 S3): unarchived, it holds no workspace (the owner
  // links it). A workspace.json that outlived the archive (a failed delete)
  // goes first, or a restart would link it; if it can't, nothing is opened.
  try {
    fs.rmSync(path.join(dir, WORKSPACE_FILE), { force: true });
  } catch (e) {
    throw new CompanyError(
      500,
      'workspace_not_saved',
      `Company ${id} was not opened: its old ${WORKSPACE_FILE} can't be removed (${
        (e as Error).message
      })`
    );
  }
  // As the launcher does before a build opens a file (local-app/backup.js).
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { backupBeforeOpen } = require('../local-app/backup') as {
    backupBeforeOpen: (
      o: Record<string, unknown>
    ) => Promise<{ backup: string | null; reason: string }>;
  };
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const Database = require('better-sqlite3') as unknown;
  let backup: { backup: string | null; reason: string };
  try {
    backup = await backupBeforeOpen({
      dataDir: dir,
      dbPath: path.join(dir, COMPANY_FILE),
      appRoot,
      Database,
    });
  } catch (e) {
    throw new CompanyError(
      500,
      'backup_failed',
      `Company ${id} was not opened: its backup failed (${
        (e as Error).message
      })`
    );
  }
  const fyo = await openCompanyFolder(id, approver, agent);
  fs.unlinkSync(path.join(dir, ARCHIVED_FILE));
  setArchived({ id, forget: true });
  clearRefusedTokens(id);
  await readAtOpening(known(id));
  const { name } = await companyCard(fyo);
  await auditOwner('company_unarchive', who, {
    id,
    name,
    backup: backup.backup ? path.basename(backup.backup) : null,
  });
  const key = await runInCompany(known(id), () => agentKeyNeed(fyo));
  return { company: { id, name }, backup, key };
}

export async function renameCompany(
  id: string,
  companyNameNew: string,
  who: OwnerAct
): Promise<{ id: string; before: string | null; after: string }> {
  const company = id === MAIN_COMPANY ? mainCompany() : known(id);
  const fyo = company.fyo();
  if (!fyo)
    throw new CompanyError(
      503,
      'core_not_ready',
      `Company ${id}'s file is still opening; retry shortly`
    );
  const before = await runInCompany(company, () =>
    serialized(async () => {
      const doc = await fyo.doc.getDoc('AccountingSettings');
      const was = (doc.companyName as string | undefined) ?? null;
      await doc.setAndSync({ companyName: companyNameNew });
      return was;
    })
  );
  if (id === MAIN_COMPANY) setCoreCompanyName(companyNameNew);
  await auditOwner('company_rename', who, {
    id,
    before,
    after: companyNameNew,
  });
  return { id, before, after: companyNameNew };
}

/** #64 item 3: the owner sees a further company's approver token, to pass on. */
export async function revealApproverToken(
  id: string,
  who: OwnerAct,
  /** Just before it is shown: a release used up, for the record. */
  beforeShow: () => object = () => ({})
): Promise<{ id: string; approverToken: string }> {
  if (id === MAIN_COMPANY)
    throw new CompanyError(
      400,
      'main_token_not_shown',
      "main's approver token is the owner's own; it was shown once on the setup page"
    );
  const company = known(id);
  const token = company.approverToken()?.trim();
  if (!token)
    throw new CompanyError(
      409,
      'incomplete',
      `Company ${id} has no approver token`
    );
  await auditOwner('company_token_shown', who, { id, ...beforeShow() });
  return { id, approverToken: token };
}

/**
 * #68 (lead r84/r85, option A): a company's agent token, for the owner to
 * give that company's agent. Any open company, `main` too; never an
 * archived one. Recorded in `main`'s log (`agent_token_shown`), never with
 * the token. An agent key can't approve or reach the approver surface, so
 * showing it again on purpose widens nothing.
 */
export async function revealAgentToken(
  id: string,
  who: OwnerAct
): Promise<{ id: string; agentToken: string }> {
  const company = id === MAIN_COMPANY ? mainCompany() : companyById(id);
  if (!company) {
    if (isArchived(id))
      throw new CompanyError(
        409,
        'company_archived',
        `Company ${id} is archived`
      );
    throw new CompanyError(404, 'company_not_found', `No company ${id}`);
  }
  const token = company.agentToken()?.trim();
  if (!token)
    throw new CompanyError(
      409,
      'incomplete',
      `Company ${id} has no agent token`
    );
  await auditOwner('agent_token_shown', who, { id });
  return { id, agentToken: token };
}

/** #83: an open company (main too); archived or unknown is refused. */
function openCompany(id: string): CompanyContext {
  const company = id === MAIN_COMPANY ? mainCompany() : companyById(id);
  if (company) return company;
  if (isArchived(id))
    throw new CompanyError(
      409,
      'company_archived',
      `Company ${id} is archived`
    );
  throw new CompanyError(404, 'company_not_found', `No company ${id}`);
}

/**
 * #83 (lead r101, plan §3): the owner replaces a company's agent key. The
 * old key is refused from the next request on; the new one is shown once,
 * for the Human to put in the workspace's secret. The binding stays.
 * Recorded in `main`'s log (`agent_token_replaced`), never with a key.
 */
export async function replaceCompanyAgentToken(
  id: string,
  who: OwnerAct
): Promise<{ id: string; agentToken: string }> {
  openCompany(id);
  const agentToken = replaceAgentToken(id);
  // #83 P4 (S3-4): the act the company's workspace alert asked for.
  closeWorkspaceAlert(id, 'agent_key_replaced');
  await recordDone(
    'agent_token_replaced',
    who,
    { id },
    `Company ${id}'s agent key was replaced (Show agent key gives the new one)`
  );
  return { id, agentToken };
}

/**
 * #83 (plan §2, Q3): the owner binds a company to a workspace before its
 * agent's first call, so that call can't bind another. Refused when the
 * company is bound already (unbind first) or the workspace keeps another
 * company. Recorded (`workspace_bound`).
 */
export async function bindCompanyWorkspace(
  id: string,
  slugGiven: unknown,
  who: OwnerAct
): Promise<{
  id: string;
  workspace: WorkspaceBinding;
  settled?: { id: string; workspace: WorkspaceBinding };
}> {
  openCompany(id);
  const slug = workspaceSlugOf(slugGiven);
  if (!slug)
    throw new CompanyError(
      400,
      'workspace_slug',
      'workspaceSlug: the workspace slug (letters, digits, ".", "_" and "-", at most 100)'
    );
  const bound = bindingOf(id);
  if (bound)
    throw new CompanyError(
      409,
      'company_bound',
      `Company ${id} is bound to a workspace already: unbind it first`
    );
  const holder = companyBoundTo(slug);
  if (holder !== null)
    throw new CompanyError(
      409,
      'workspace_has_company',
      `That workspace keeps company ${holder}'s books; a workspace keeps one company's`
    );
  // #83 P4: a contested workspace goes to one of its contestants.
  const contest = workspaceContest(slug);
  if (contest && !contest.includes(id))
    throw new CompanyError(
      409,
      'workspace_contested',
      `Companies ${contest.join(
        ' and '
      )} name that workspace from the same time: link one of them to it, or give this company another`
    );
  // verifier-2 r78: linking a tied company elsewhere links the one left in
  // its tie (workspaceBinding forget()); the owner's act closes its alert too.
  const wasTied = contestOf(id);
  let workspace: WorkspaceBinding;
  try {
    workspace = bindWorkspace(id, slug, 'owner');
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] company ${id} could not be linked to workspace ${slug}: ${
        (e as Error).message
      }`
    );
    throw new CompanyError(
      503,
      'workspace_not_saved',
      "Pacioli couldn't record this workspace for the company; retry shortly"
    );
  }
  closeWorkspaceAlert(id, 'workspace_linked');
  const left = wasTied?.with.length === 1 ? wasTied.with[0] : null;
  const leftLink = left ? bindingOf(left) : null;
  const settled =
    left &&
    leftLink &&
    wasTied?.workspaceSlug !== slug &&
    leftLink.workspaceSlug === wasTied?.workspaceSlug
      ? { id: left, workspace: leftLink }
      : undefined;
  if (settled) closeWorkspaceAlert(settled.id, 'workspace_linked');
  await recordDone(
    'workspace_bound',
    who,
    { id, workspaceSlug: slug },
    `Company ${id} was linked to workspace ${slug}`
  );
  // lead r113 (S4-3): the notice says the one left is linked too.
  return settled ? { id, workspace, settled } : { id, workspace };
}

/**
 * #83 (plan §2-3): the owner unbinds a company: its workspace.json goes and
 * its agent key is replaced, so the old workspace's secret stops working.
 * The new key is shown once. `main` with a key set in the environment is
 * unbound and its key kept (`agentKeyReplaced: false`, with why): the
 * owner replaces it there. Recorded (`workspace_unbound`).
 *
 * If workspace.json can't be deleted after the key was replaced (verifier
 * r75 note 1, core-dev r87 note 4), the answer still gives the new key,
 * with `unbound: null`, `stillBound` and why, and the replacement is
 * recorded (`agent_token_replaced`, `unbindFailed`): the company stays
 * linked, and its old workspace's key no longer works.
 */
export async function unbindCompanyWorkspace(
  id: string,
  who: OwnerAct
): Promise<{
  id: string;
  unbound: WorkspaceBinding | null;
  stillBound?: WorkspaceBinding;
  agentToken: string | null;
  agentKeyReplaced: boolean;
  why?: string;
}> {
  openCompany(id);
  const was = bindingOf(id);
  if (!was)
    throw new CompanyError(
      409,
      'company_not_bound',
      `Company ${id} isn't bound to a workspace`
    );
  let agentToken: string | null = null;
  let why: string | undefined;
  try {
    agentToken = replaceAgentToken(id);
  } catch (e) {
    if (!(e instanceof CompanyError) || e.code !== 'agent_key_in_env') throw e;
    // core-dev r87 note 5: the old workspace still holds a key that works.
    why =
      "main's agent key is set in PACIOLI_AGENT_TOOL_TOKEN, so it was kept, and the old workspace's next call would link main to it again. Bind the new workspace ahead until you replace the key there and restart (docs/getting-started.md).";
  }
  try {
    unbindWorkspace(id);
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] company ${id}'s ${WORKSPACE_FILE} can't be deleted: ${
        (e as Error).message
      }`
    );
    if (agentToken === null) throw e;
    closeWorkspaceAlert(id, 'agent_key_replaced');
    await recordDone(
      'agent_token_replaced',
      who,
      { id, unbindFailed: true },
      `Company ${id}'s agent key was replaced, but it is still linked to workspace ${was.workspaceSlug}`
    );
    return {
      id,
      unbound: null,
      stillBound: was,
      agentToken,
      agentKeyReplaced: true,
      why: `The agent key was replaced, but ${WORKSPACE_FILE} couldn't be deleted (the server log says why): company ${id} is still linked to workspace ${was.workspaceSlug}. Put the new key in that workspace's secret, or fix the file and unlink again.`,
    };
  }
  closeWorkspaceAlert(id, 'workspace_unlinked');
  await recordDone(
    'workspace_unbound',
    who,
    {
      id,
      workspaceSlug: was.workspaceSlug,
      agentKeyReplaced: agentToken !== null,
    },
    agentToken === null
      ? `Company ${id} was unlinked from workspace ${was.workspaceSlug}`
      : `Company ${id} was unlinked from workspace ${was.workspaceSlug} and its agent key replaced (Show agent key gives the new one)`
  );
  return {
    id,
    unbound: was,
    agentToken,
    agentKeyReplaced: agentToken !== null,
    ...(why ? { why } : {}),
  };
}
