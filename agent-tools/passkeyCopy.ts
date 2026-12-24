/**
 * Issue 360, part 3: the copy of the passkeys' chain beside the company file,
 * and putting a damaged row back from it (passkeyRepair.ts says which).
 *
 * It holds public keys, statements and signatures, nothing secret, and is
 * believed in nothing. After each ceremony, and when a company is opened,
 * the links that hold in the file and that it lacks are added, once they are
 * committed. Nothing is ever taken out of it: links that only the copy has
 * say that an older file was put back.
 *
 * The server keeps it (server/rulesMemory.ts), as the copy of the rules.
 */
import { Fyo } from 'fyo';
import { DocValueMap, RawValueMap } from 'fyo/core/types';
import { PASSKEY_REPAIR } from 'models/baseModels/ApproverPasskey/ApproverPasskey';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import { currentCompanyId } from './companyContext';
import type { RulesMemory } from './keptRules';
import {
  ACTION_OF,
  ActStatement,
  PasskeyChain,
  StoredPasskey,
} from './passkeyChain';
import { fromBase64url, readAuthenticatorData } from './passkeyCheck';
import { ChainRows, Repair, repairFrom } from './passkeyRepair';
import {
  chainRows,
  PasskeyAct,
  readPasskeys,
  recordedLinks,
  refused,
} from './passkeys';
import { recordApproverAction } from './selfApproval';

let memory: RulesMemory | null = null;
export function setPasskeysMemory(m: RulesMemory | null): void {
  memory = m;
}

const PASSKEYS = ModelNameEnum.ApproverPasskey;
const ACTIONS = 'ApproverAction';
type Row = Record<string, unknown> & { name: string };
/** Whole rows, by table: what goes back is written as it was. */
interface Kept {
  passkeys: Row[];
  acts: Row[];
}

const isRows = (v: unknown): v is Row[] =>
  Array.isArray(v) &&
  v.every(
    (r) =>
      r !== null && typeof r === 'object' && typeof (r as Row).name === 'string'
  );

/** Null: there is none, or it can't be read. */
function readCopy(): Kept | null {
  try {
    const text = memory?.read(currentCompanyId());
    if (!text) return null;
    const { passkeys, acts } = JSON.parse(text) as Partial<Kept>;
    return isRows(passkeys) && isRows(acts) ? { passkeys, acts } : null;
  } catch {
    return null;
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v : '');
const linksIn = ({ passkeys, acts }: Kept): ChainRows => ({
  passkeys: passkeys.map((p) => ({
    ...(p as unknown as StoredPasskey),
    addProof: text(p.addProof),
    addedWith: text(p.addedWith),
    // The revoke is a link of its own, and says so there.
    revokedAt: null,
  })),
  acts: acts.map((a) => ({
    actionId: a.name,
    action: text(a.action),
    statement: text(a.passkeyStatement),
    assertion: text(a.passkeyAssertion),
  })),
});

async function wholeRows(
  fyo: Fyo,
  schemaName: string,
  names: Set<string>
): Promise<Row[]> {
  const fields = fyo.schemaMap[schemaName]!.fields.filter(
    (f) => !(f as { computed?: boolean }).computed
  ).map((f) => f.fieldname);
  const rows = await fyo.db.getAllRaw(schemaName, {
    fields: [...new Set([...fields, 'name'])],
  });
  return rows.filter((r) => names.has(String(r.name))) as Row[];
}

/** Adds what the file has and the copy lacks. False: it can't be written. */
export async function keepPasskeys(fyo: Fyo): Promise<boolean> {
  if (!memory) return true;
  try {
    const { passkeys, acts } = await chainRows(fyo);
    if (!passkeys.length && !acts.length) return true;
    const { changed, fork } = await readPasskeys(fyo);
    // At a fork nobody knows yet which branch is the company's.
    if (fork) return true;
    const holds = (name: string) => !changed.includes(name);
    const [ours, done] = await Promise.all([
      wholeRows(
        fyo,
        PASSKEYS,
        new Set(passkeys.map((p) => p.name).filter(holds))
      ),
      wholeRows(
        fyo,
        ACTIONS,
        new Set(acts.map((a) => a.actionId).filter(holds))
      ),
    ]);
    const copy = readCopy();
    const together = (old: Row[], now: Row[]) => [
      ...old.filter((o) => !now.some((n) => n.name === o.name)),
      ...now,
    ];
    const next = JSON.stringify({
      passkeys: together(copy?.passkeys ?? [], ours),
      acts: together(copy?.acts ?? [], done),
    });
    if (next !== JSON.stringify(copy)) memory.write(currentCompanyId(), next);
    return true;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `[pacioli] could not keep the passkeys' records beside the company file: ${
        (error as Error).message
      }`
    );
    return false;
  }
}

/** What the copy could put back; `chain` null: nothing. */
export async function passkeyRepair(
  fyo: Fyo
): Promise<Repair & { copy: 'none' | 'read' }> {
  const copy = readCopy();
  const file = await chainRows(fyo);
  const none = { chain: null, putBack: { passkeys: [], acts: [] } };
  if (!copy) return { ...none, onlyInCopy: [], copy: 'none' };
  const recorded = await recordedLinks(fyo);
  const repair = repairFrom({ ...file, recorded }, linksIn(copy));
  // Another act got the number of one that is gone: it isn't written over.
  const names = repair.putBack.acts
    .map((a) => a.actionId)
    .filter((name) => !file.acts.some((a) => a.actionId === name));
  const taken = await wholeRows(fyo, ACTIONS, new Set(names));
  return { ...repair, ...(taken.length ? none : {}), copy: 'read' };
}

/** The highest count in anything that this passkey signed. */
async function highestCount(fyo: Fyo, credentialId: string): Promise<number> {
  let highest = 0;
  const look = (assertion: unknown) => {
    const a = assertion as {
      credentialId?: unknown;
      authenticatorData?: unknown;
    } | null;
    if (a?.credentialId !== credentialId) return;
    const data = fromBase64url(a.authenticatorData);
    const count = data && readAuthenticatorData(data)?.signCount;
    if (count) highest = Math.max(highest, count);
  };
  const parsed = (json: unknown): Record<string, unknown> | null => {
    try {
      return JSON.parse(String(json)) as Record<string, unknown> | null;
    } catch {
      return null;
    }
  };
  for (const table of [
    ACTIONS,
    'AgentApproval',
    'AgentApprovalBatch',
    'ApprovalRuleSet',
    'ApproverChange',
  ]) {
    const rows = await fyo.db.getAllRaw(table, {
      fields: ['passkeyAssertion'],
      filters: { passkeyAssertion: ['!=', ''] },
    });
    for (const r of rows) look(parsed(r.passkeyAssertion));
  }
  for (const { addProof } of await fyo.db.getAllRaw(PASSKEYS, {
    fields: ['addProof'],
  })) {
    const proof = parsed(addProof);
    look(proof?.assertion);
    look((proof?.before as { assertion?: unknown } | undefined)?.assertion);
  }
  return highest;
}

/**
 * Puts back what the copy can, all or nothing, and records it. It gives
 * nobody anything that wasn't signed for in this very chain, so it asks for
 * no passkey; the owner looks at it and says yes.
 */
export async function putPasskeysBack(
  fyo: Fyo,
  act: PasskeyAct
): Promise<{ chain: PasskeyChain; names: string[] }> {
  const copy = readCopy();
  const result = await withDbTransaction(fyo, async () => {
    const { chain, putBack } = await passkeyRepair(fyo);
    if (!copy || !chain)
      throw refused(
        'The copy beside the company file has nothing that can go back.',
        'NOTHING_TO_PUT_BACK'
      );
    const names = [
      ...putBack.passkeys.map((p) => p.name),
      ...putBack.acts.map((a) => a.actionId),
    ];
    // What stood there under these names goes into the record of this act.
    const replaced: Record<string, Row[]> = {
      [PASSKEYS]: await wholeRows(fyo, PASSKEYS, new Set(names)),
      [ACTIONS]: await wholeRows(fyo, ACTIONS, new Set(names)),
    };
    const stood = (table: string, { name }: Row) =>
      replaced[table].some((x) => x.name === name);
    for (const row of copy.acts.filter((a) => names.includes(a.name))) {
      const values = actValues(row);
      if (stood(ACTIONS, row)) await fyo.db.update(ACTIONS, values);
      else await fyo.doc.getNewDoc(ACTIONS, values, false).sync();
    }
    for (const row of copy.passkeys.filter((p) => names.includes(p.name))) {
      if (stood(PASSKEYS, row))
        await fyo.db.delete(PASSKEYS, row.name, PASSKEY_REPAIR);
      await putPasskeyBack(fyo, act, chain, row);
    }
    await recordApproverAction(fyo, {
      action: 'passkeys_put_back',
      approverId: act.approverId,
      approverKind: 'human',
      reason: act.reason,
      detail: { rows: names, replaced },
    });
    // Read from the file again, as at every write of the chain.
    const after = await readPasskeys(fyo);
    if (
      after.broken.length ||
      after.codeTaken ||
      after.head !== chain.head ||
      names.some((n) => after.changed.includes(n))
    )
      throw refused(
        'What was put back does not hold in the file.',
        'NOT_A_LINK'
      );
    return { chain: after, names };
  });
  await keepPasskeys(fyo);
  return result;
}

/** What was signed says what the action was; the rest is as it was kept. */
function actValues(row: Row): DocValueMap {
  const statement = text(row.passkeyStatement);
  const { v, passkey } = JSON.parse(statement) as ActStatement;
  return {
    name: row.name,
    action: ACTION_OF[v],
    approverId: text(row.approverId) || '?',
    approverKind: 'human',
    reason: text(row.reason) || '?',
    detail: text(row.detail),
    passkey,
    passkeyStatement: statement,
    passkeyAssertion: text(row.passkeyAssertion),
  };
}

async function putPasskeyBack(
  fyo: Fyo,
  act: PasskeyAct,
  chain: PasskeyChain,
  row: Row
) {
  const values: Record<string, unknown> = {};
  for (const { fieldname, fieldtype } of fyo.schemaMap[PASSKEYS]!.fields)
    if (row[fieldname] !== undefined && !SET_LATER.has(fieldname))
      values[fieldname] =
        fieldtype === 'Check' ? !!row[fieldname] : row[fieldname];
  await fyo.doc.getNewDoc(PASSKEYS, values as DocValueMap, false).sync();
  const credentialId = text(row.credentialId);
  // Either one counts: the signed revoke, or the row as it was kept.
  const revokedAt =
    chain.passkeys.get(credentialId)?.revokedAt || text(row.revokedAt);
  if (revokedAt)
    await fyo.db.updateOneWay(PASSKEYS, row.name, 'revokedAt', {
      revokedAt,
      revokedBy: text(row.revokedBy) || act.approverId,
    });
  // The copy was kept when it was added: what it signed since says more.
  const signCount = Math.max(
    Number(row.signCount) || 0,
    await highestCount(fyo, credentialId)
  );
  if (signCount)
    await fyo.db.updateOneWay(PASSKEYS, row.name, 'signCount', { signCount });
}
const SET_LATER = new Set([
  'signCount',
  'revokedAt',
  'revokedBy',
  'created',
  'createdBy',
  'modified',
  'modifiedBy',
]);
