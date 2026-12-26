/**
 * Issue 363: "Agents always need their key", a company's setting.
 *
 * On this computer the agent tools answer without a key until the company
 * has a cashier, a named approver or a viewer, or there are several
 * companies. With this setting on they need the agent's key from the first
 * call. It only tightens: off, or never set, is as it was.
 *
 * - Kept in the company file (SystemSettings.agentKeyAlways: 'on', 'off' or
 *   nothing). Only setAgentKeyAlways writes it: the owner's act, recorded.
 *   No agent tool has the field, and the model refuses any other change of
 *   it (fyo/models/SystemSettings.ts).
 * - A company file can be put back from an older copy, with the setting as
 *   it was then. So what the owner chose last is remembered beside the file
 *   too (`AgentKeyMemory`; server/agentKeyMemory.ts). Remembered on, and the
 *   file doesn't say on: the key stays needed (`keptOn`) until the owner
 *   decides. Every change by the owner rewrites both, so it doesn't matter
 *   what the older copy has recorded. With nothing remembered (another
 *   computer) the file's own state counts, so nobody is shut out.
 * - Anything that can't be read counts as on.
 */
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { agentToken } from './approvals';
import { companyHasLiveCashiers, loadCashiers } from './cashierCredential';
import { currentCompanyId, openCompanyCount } from './companyContext';
import { AgentToolError } from './errors';
import { besideTheQueue, lastRead } from './lastRead';
import {
  companyHasLivePersons,
  loadPersonCredentials,
} from './personCredential';
import { recordApproverAction } from './selfApproval';
import type { AgentKeyNeed, AgentKeyReason } from './viewTypes';

export const AGENT_KEY_ALWAYS = 'agentKeyAlways';

/** What was chosen last, kept outside the company file. */
export interface AgentKeyMemory {
  /** Null: nothing is remembered. Throws when it can't be read. */
  read(companyId: string): 'on' | 'off' | null;
  write(companyId: string, state: 'on' | 'off'): void;
}
let memory: AgentKeyMemory | null = null;
export function setAgentKeyMemory(m: AgentKeyMemory | null): void {
  memory = m;
}

export interface AgentKeyAlways {
  /** What the company file says; 'unreadable' counts as on. */
  stored: AgentKeyNeed['stored'];
  /** The file doesn't say on, but it was on: needed until the owner decides. */
  keptOn: boolean;
  /** The key is always needed: the file says so, or `keptOn`. */
  always: boolean;
}

function remembered(): 'on' | 'off' | null {
  try {
    return memory?.read(currentCompanyId()) ?? null;
  } catch {
    // There is something, and it can't be read.
    return 'on';
  }
}

function remember(state: 'on' | 'off'): void {
  memory?.write(currentCompanyId(), state);
}

async function storedIn(fyo: Fyo): Promise<AgentKeyAlways['stored']> {
  try {
    const rows = await fyo.db.getSingleValues({
      fieldname: AGENT_KEY_ALWAYS,
      parent: ModelNameEnum.SystemSettings,
    });
    const v = rows[0]?.value ?? null;
    if (v === null || v === '') return null;
    return v === 'on' || v === 'off' ? v : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

/** The setting of the request's company, `fyo` its open file. */
export async function agentKeyAlways(fyo: Fyo): Promise<AgentKeyAlways> {
  const stored = await lastRead(fyo, AGENT_KEY_ALWAYS, () => storedIn(fyo), [
    ModelNameEnum.SystemSettings,
  ]);
  const last = remembered();
  // Not beside the queue: the owner may be turning it off just now.
  if (stored === 'on' && last !== 'on' && !besideTheQueue(fyo)) {
    // The first look at a file that came with it on.
    try {
      remember('on');
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] could not remember that agents always need their key: ${
          (error as Error).message
        }`
      );
    }
  }
  const keptOn = (stored === null || stored === 'off') && last === 'on';
  return {
    stored,
    keptOn,
    always: stored === 'on' || stored === 'unreadable' || keptOn,
  };
}

export type { AgentKeyNeed, AgentKeyReason };

export async function agentKeyNeed(fyo: Fyo): Promise<AgentKeyNeed> {
  const setting = await agentKeyAlways(fyo);
  await loadCashiers(fyo);
  await loadPersonCredentials(fyo);
  const because: AgentKeyReason[] = [
    ...(openCompanyCount() > 1 ? (['several_companies'] as const) : []),
    ...(companyHasLiveCashiers(fyo) ? (['cashier_sign_ins'] as const) : []),
    ...(companyHasLivePersons(fyo) ? (['person_sign_ins'] as const) : []),
    ...(setting.always ? (['agent_key_always'] as const) : []),
  ];
  return {
    agentKeyRequired: because.length > 0,
    because,
    keptOn: setting.keptOn,
    stored: setting.stored,
  };
}

/** The one write of the field: past the model, which refuses every other. */
async function store(fyo: Fyo, state: 'on' | 'off'): Promise<void> {
  await fyo.db.update(ModelNameEnum.SystemSettings, {
    [AGENT_KEY_ALWAYS]: state,
  });
}
/** The open settings as stored, so that saving them later changes nothing. */
async function refresh(fyo: Fyo, state: 'on' | 'off'): Promise<void> {
  await fyo.singles.SystemSettings?.set(AGENT_KEY_ALWAYS, state);
}

export interface AgentKeyChange extends AgentKeyNeed {
  changed: boolean;
  actionId: string | null;
}

/**
 * The owner turns it on or off, with a name and a reason, recorded. On asks
 * for an agent key to exist: without one no agent could work. Off after
 * `keptOn` is a decision too, and is recorded.
 */
export async function setAgentKeyAlways(
  fyo: Fyo,
  on: boolean,
  by: { approverId: string; approverKind: 'human' | 'delegate'; reason: string }
): Promise<AgentKeyChange> {
  const before = await agentKeyAlways(fyo);
  if (on ? before.stored === 'on' : !before.always)
    return { changed: false, actionId: null, ...(await agentKeyNeed(fyo)) };
  if (on && !agentToken())
    throw new AgentToolError(
      'BUSINESS_RULE_VIOLATION',
      'This company has no agent key, so no agent could work. Start Pacioli with its launcher (local-app/start.js), which makes the key, or set PACIOLI_AGENT_TOOL_TOKEN; then turn this on. Nothing was changed.',
      { reason: 'no_agent_key' }
    );
  const state = on ? 'on' : 'off';
  // Off is remembered first: if that fails, nothing has changed. The file
  // still says on until the write below, so the key stays needed meanwhile.
  if (!on) remember('off');
  let actionId: string;
  try {
    actionId = await withDbTransaction(fyo, async () => {
      await store(fyo, state);
      return recordApproverAction(fyo, {
        action: 'set_agent_key_always',
        approverId: by.approverId,
        approverKind: by.approverKind,
        reason: by.reason,
        detail: { before: before.stored, after: state, keptOn: before.keptOn },
      });
    });
  } catch (error) {
    if (!on) remember('on');
    throw error;
  }
  await refresh(fyo, state);
  // A call answered between the two writes saw the file still on, and
  // remembered that: off once more. Failing, the key stays needed, and the
  // answer below says so. (On is remembered by agentKeyAlways itself.)
  if (!on) {
    try {
      remember('off');
    } catch {
      // said by keptOn
    }
  }
  return { changed: true, actionId, ...(await agentKeyNeed(fyo)) };
}

/**
 * A new company starts with it on, if it has an agent key. Never stops the
 * company being made: what it answers is what is in force.
 */
export async function startWithAgentKeyAlways(fyo: Fyo): Promise<boolean> {
  try {
    if (!agentToken()) return false;
    await store(fyo, 'on');
    await refresh(fyo, 'on');
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] the new company was made without "agents always need their key": ${
        (error as Error).message
      }`
    );
  }
  return (await agentKeyAlways(fyo)).always;
}
