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
import {
  ACTION_OF,
  ActStatement,
  linkOf,
  PasskeyChain,
  StoredPasskey,
} from './passkeyChain';
import { fromBase64url, readAuthenticatorData } from './passkeyCheck';
import { passkeysBeside, passkeysMemory } from './passkeyMemory';
import { ChainRows, Repair, repairFrom } from './passkeyRepair';
import {
  chainRows,
  PasskeyAct,
  readPasskeys,
  recordedLinks,
  refused,
} from './passkeys';
import { recordApproverAction } from './selfApproval';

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
    const text = passkeysMemory()?.read(currentCompanyId());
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
  const memory = passkeysMemory();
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

/** What only the copy has: the file is probably from before it. */
export interface LackedLinks {
  /** By what each says, sorted. */
  links: string[];
  /** When the first of them was made. */
  since: string | null;
}

/**
 * The links that the copy has and the file lacks, or null. Nothing in it is
 * believed: a copy that anybody wrote only asks the owner to look.
 */
export async function lackedLinks(fyo: Fyo): Promise<LackedLinks | null> {
  if (!passkeysBeside()) return null;
  const copy = readCopy();
  // As good as another file's: only the owner can say what it is.
  if (!copy) return { links: ['unreadable'], since: null };
  const { passkeys, acts } = await chainRows(fyo);
  const has = new Set([...passkeys, ...acts].map((x) => linkOf(x).hash));
  const beside = linksIn(copy);
  const lacks = <T extends ChainRows['passkeys'][0] | ChainRows['acts'][0]>(
    rows: T[]
  ) => rows.filter((x) => !has.has(linkOf(x).hash));
  const [people, done] = [lacks(beside.passkeys), lacks(beside.acts)];
  if (!people.length && !done.length) return null;
  const times = people.map((p) => p.addedAt).filter((x) => Date.parse(x) > 0);
  return {
    links: [
      ...new Set([...people, ...done].map((x) => String(linkOf(x).hash))),
    ].sort(),
    since: times.sort()[0] ?? null,
  };
}

/** What the copy could put back; `chain` null: nothing. */
export async function passkeyRepair(
  fyo: Fyo,
  copy = readCopy()
): Promise<Repair & { copy: 'none' | 'read' }> {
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
    look(parsed(addProof)?.assertion);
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
    // The same copy that is judged is what is written.
    const { chain, putBack } = await passkeyRepair(fyo, copy);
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
      replaced[table].find((x) => x.name === name);
    for (const row of copy.acts.filter((a) => names.includes(a.name))) {
      if (stood(ACTIONS, row))
        await fyo.db.delete(ACTIONS, row.name, PASSKEY_REPAIR);
      await fyo.db.insert(ACTIONS, actValues(row));
    }
    for (const row of copy.passkeys.filter((p) => names.includes(p.name))) {
      const before = stood(PASSKEYS, row);
      if (before) await fyo.db.delete(PASSKEYS, row.name, PASSKEY_REPAIR);
      await putPasskeyBack(fyo, act, chain, row, before);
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
    rulesVersion: Number(row.rulesVersion) || 0,
    rulesHash: text(row.rulesHash) || null,
    keyId: text(row.keyId) || null,
    signature: text(row.signature) || null,
    // When it was done, and not when it went back.
    created: timeOf(row.created),
    createdBy: text(row.createdBy) || '?',
    modified: new Date(),
    modifiedBy: text(row.createdBy) || '?',
  };
}
const timeOf = (v: unknown) => {
  const at = new Date(String(v));
  return Number.isNaN(at.getTime()) ? new Date() : at;
};

async function putPasskeyBack(
  fyo: Fyo,
  act: PasskeyAct,
  chain: PasskeyChain,
  row: Row,
  /** The damaged one: what it says of a revoke and the count still counts. */
  before: Row | undefined
) {
  const values: Record<string, unknown> = {};
  for (const { fieldname, fieldtype } of fyo.schemaMap[PASSKEYS]!.fields)
    if (row[fieldname] !== undefined && !SET_LATER.has(fieldname))
      values[fieldname] =
        fieldtype === 'Check' ? !!row[fieldname] : row[fieldname];
  await fyo.doc.getNewDoc(PASSKEYS, values as DocValueMap, false).sync();
  const credentialId = text(row.credentialId);
  // The earliest revoke of all: the signed one, the kept row, and the damaged.
  // One whose time can't be read counts from ever, as in `inForce`.
  const signed = chain.passkeys.get(credentialId)?.revokedAt;
  const since = (r: { revokedAt: string }) => Date.parse(r.revokedAt) || 0;
  const [first] = [
    { revokedAt: signed ?? '', revokedBy: row.revokedBy },
    { revokedAt: text(row.revokedAt), revokedBy: row.revokedBy },
    { revokedAt: text(before?.revokedAt), revokedBy: before?.revokedBy },
  ]
    .filter((r) => r.revokedAt)
    .sort((a, b) => since(a) - since(b));
  if (first)
    await fyo.db.updateOneWay(PASSKEYS, row.name, 'revokedAt', {
      revokedAt: first.revokedAt,
      revokedBy: text(first.revokedBy) || act.approverId,
    });
  // And the highest count: these, and all that it signed.
  const signCount = Math.max(
    Number(row.signCount) || 0,
    Number(before?.signCount) || 0,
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
