/**
 * Issue 268: a company file put back from a backup holds an approval that was
 * withdrawn since as approved. So each withdrawal is also kept in a note beside
 * the file: the signed act as it is stored, and the approvals it took back, by
 * their signatures, as the numbers are given out again after that.
 *
 * It only ever refuses. It is written just before the commit, so a stop in
 * between leaves a refusal too many, never one too few; if the commit itself
 * fails, it is taken out again. Without a note, or with one that can't be
 * read, the file alone counts.
 */
import type { Fyo } from 'fyo';
import { atTheEnd, beforeCommit } from 'models/dbTransaction';
import type { ApprovalAction } from './approvals';
import { AGENT_APPROVAL, listApprovalRecords } from './approvals';
import {
  AGENT_APPROVAL_BATCH,
  AGENT_APPROVAL_BATCH_ITEM,
  getBatch,
} from './batches';
import { currentCompanyId } from './companyContext';
import { ACTION_SIGNED_FIELDS, APPROVER_ACTION } from './selfApproval';

type Row = Record<string, unknown>;
interface Document {
  schemaName: string;
  name: string;
}
interface Signed {
  id: string;
  isBatch: boolean;
  signature: string;
}
export interface NotedWithdrawal {
  /** The act's own row, with what its signature is over. */
  act: Row;
  /** Every yes to these documents that it took back. */
  approvals: Signed[];
  /** When each was entered: a name can be given out again too. */
  documents: (Document & { created: string | null })[];
}

export interface WithdrawnMemory {
  /** Null: there is none, or nowhere to keep one. Throws: unreadable. */
  read(companyId: string): NotedWithdrawal[] | null;
  write(companyId: string, all: NotedWithdrawal[]): void;
}
let memory: WithdrawnMemory | null = null;
export function setWithdrawnMemory(m: WithdrawnMemory | null): void {
  memory = m;
}

function noted(companyId: string): NotedWithdrawal[] {
  try {
    return memory?.read(companyId) ?? [];
  } catch {
    return [];
  }
}

const isSameAct = (a: Row, b: Row) =>
  a.name === b.name && a.signature === b.signature;
const timeOf = (at: unknown): string | null => {
  const time = new Date(at as string);
  return at && !Number.isNaN(time.getTime()) ? time.toISOString() : null;
};

async function rowOf(
  fyo: Fyo,
  schemaName: string,
  name: string,
  fields: string[]
): Promise<Row | undefined> {
  return (
    (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: { name },
    })) as Row[]
  )[0];
}

/** In the transaction that wrote the act `id`. */
export async function noteWithdrawal(
  fyo: Fyo,
  id: string,
  action: ApprovalAction,
  documents: Document[]
): Promise<void> {
  if (!memory) return;
  const act = (await rowOf(fyo, APPROVER_ACTION, id, [
    ...ACTION_SIGNED_FIELDS,
    'created',
  ]))!;
  const approvals = new Map<string, Signed>();
  const add = (
    of: { id: string; status: string; signature: string | null } | null,
    isBatch: boolean
  ) => {
    if (of?.status === 'approved' && of.signature)
      approvals.set(of.id, { id: of.id, isBatch, signature: of.signature });
  };
  const its: NotedWithdrawal['documents'] = [];
  for (const { schemaName, name } of documents) {
    const row = await rowOf(fyo, schemaName, name, ['created']);
    its.push({ schemaName, name, created: timeOf(row?.created) });
    for (const a of await listApprovalRecords(fyo, {
      ...{ schemaName, name, action },
    }))
      add(a, false);
    if (action !== 'submit') continue;
    for (const { batch } of (await fyo.db.getAllRaw(AGENT_APPROVAL_BATCH_ITEM, {
      fields: ['batch'],
      filters: { referenceType: schemaName, referenceName: name },
    })) as { batch: string }[])
      add(await getBatch(fyo, batch), true);
  }
  const entry: NotedWithdrawal = {
    ...{ act, approvals: [...approvals.values()], documents: its },
  };
  const companyId = currentCompanyId();
  const others = () =>
    noted(companyId).filter((x) => !isSameAct(x.act, entry.act));
  beforeCommit(fyo, () => memory?.write(companyId, [...others(), entry]));
  await atTheEnd(fyo, (saved) => {
    if (!saved && others().length < noted(companyId).length)
      memory?.write(companyId, others());
  });
}

/** A withdrawal that the file doesn't have, and what of it is in the file. */
export interface OnlyNoted {
  act: Row;
  /** The ids of those approvals that are in the file, as they were signed. */
  overtaken: string[];
  documents: Document[];
}

/** The withdrawals that a file put back doesn't know of: `known`, its acts. */
export async function onlyNoted(fyo: Fyo, known: Row[]): Promise<OnlyNoted[]> {
  const out: OnlyNoted[] = [];
  for (const { act, approvals, documents } of noted(currentCompanyId())) {
    if (known.some((r) => isSameAct(r, act))) continue;
    const overtaken: string[] = [];
    for (const { id, isBatch, signature } of approvals) {
      const table = isBatch ? AGENT_APPROVAL_BATCH : AGENT_APPROVAL;
      const row = await rowOf(fyo, table, id, ['signature']);
      if (row?.signature === signature) overtaken.push(id);
    }
    const its: Document[] = [];
    for (const { schemaName, name, created } of documents) {
      const row = await rowOf(fyo, schemaName, name, ['created']);
      if (row && created && timeOf(row.created) === created)
        its.push({ schemaName, name });
    }
    if (its.length) out.push({ act, overtaken, documents: its });
  }
  return out;
}
