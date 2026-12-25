/**
 * Issue 360: the passkeys of a company file, made as the ceremonies would,
 * each by the passkey or the code that a test names. All names are made up.
 */
import { randomBytes } from 'crypto';
import {
  ACTION_OF,
  ActStatement,
  KeptChain,
  PasskeyChain,
  passkeyChain,
  StoredAct,
  StoredPasskey,
} from '../passkeyChain';
import { challengeFor, statementHash } from '../passkeyCheck';
import {
  AddedPasskeyStatement,
  FirstPasskeyStatement,
  NewCodeStatement,
  NextChainStatement,
  RecoveredPasskeyStatement,
  RevokedPasskeyStatement,
  SettledForkStatement,
  statementTimes,
} from '../passkeyStatements';
import { newCode, recoveryPublicKey, signWithCode } from '../recoveryCode';
import { Device, RP_ID, Signing } from './passkeyDevice360';

const START = Date.parse('2026-12-24T09:00:00.000Z');
const HOUR = 3_600_000;
/** `hours` after the first registration. */
export const time = (hours: number) => new Date(START + hours * HOUR);

export class PasskeyFile {
  rows: StoredPasskey[] = [];
  acts: StoredAct[] = [];
  /** What the settings say. */
  kept: KeptChain = { chainId: null, recoveryPublicKey: null };
  /** Instead of the newest link: what the next one follows. */
  follows: string | null = null;
  chain = 'chain-1';
  company = { id: 'main', name: 'Công ty Hoa Sen' };
  /** What the next statements of a kind say instead, before they are signed. */
  says: { v: string; other: Record<string, unknown> } | null = null;
  /** How the device signs instead: another page, another challenge. */
  signing: Partial<Signing> = {};
  private no = 0;

  action = () => `APA-${String(++this.no).padStart(4, '0')}`;
  read = (): PasskeyChain => passkeyChain(this.rows, this.acts, this.kept);
  head = () => this.follows ?? this.read().head!;
  /** As Pacioli would: a link that holds goes in with its settings. */
  private keep(id: string) {
    const { id: chainId, code, changed, fork } = this.read();
    if (!fork && !changed.includes(id))
      this.kept = { chainId, recoveryPublicKey: code?.publicKey ?? null };
  }
  private act(statement: { v: string }, by: Device) {
    const actionId = this.action();
    this.acts.push({
      actionId,
      action: ACTION_OF[statement.v as ActStatement['v']],
      statement: JSON.stringify(statement),
      assertion: JSON.stringify(this.sign(by, statement)),
    });
    this.keep(actionId);
    return actionId;
  }
  /** The names of those that count. */
  counting = () => [...this.read().passkeys.values()].map((p) => p.name);
  row = (name: string) => this.rows.find((r) => r.name === name)!;

  private common(by: Device, hours: number) {
    return {
      chain: this.chain,
      company: this.company,
      rpId: RP_ID,
      approverCredential: 'owner',
      passkey: by.key.credentialId,
      ...statementTimes(time(hours)),
    };
  }
  sign = (by: Device, statement: object) =>
    by.sign({
      challenge: challengeFor(randomBytes(32), statement),
      ...this.signing,
    });
  private said<T extends { v: string }>(statement: T): T {
    return this.says?.v === statement.v
      ? { ...statement, ...this.says.other }
      : statement;
  }

  private add(
    name: string,
    device: Device,
    hours: number,
    addedWith: string,
    proof: object,
    approverCredential = 'owner'
  ) {
    this.rows.push({
      name,
      ...device.key,
      approverCredential,
      chain: this.chain,
      rpId: RP_ID,
      addedAt: time(hours).toISOString(),
      addedWith,
      addProof: JSON.stringify(proof),
      revokedAt: null,
    });
    this.keep(name);
    return device;
  }

  first(name: string, code: Buffer, hours = 0, device = new Device()) {
    return this.add(name, device, hours, 'first', {
      ...this.signsItself(device, code, hours, null),
    });
  }
  private signsItself(
    device: Device,
    code: Buffer,
    hours: number,
    follows: string | null
  ) {
    const statement = this.said<FirstPasskeyStatement>({
      v: 'passkey-first-1',
      ...this.common(device, hours),
      follows,
      publicKey: device.key.publicKey,
      algorithm: device.key.algorithm,
      recoveryKey: recoveryPublicKey(code, this.chain),
      rules: null,
    });
    return { statement, assertion: this.sign(device, statement) };
  }

  /** A copy of this file that becomes a company of its own. */
  nextChain(
    name: string,
    by: Device,
    code: Buffer,
    hours: number,
    id = 'chain-2'
  ) {
    const device = new Device();
    const statement = this.said<NextChainStatement>({
      v: 'passkey-chain-1',
      ...this.common(by, hours),
      follows: this.head(),
      nextChain: id,
      newPasskey: device.key.credentialId,
      publicKey: device.key.publicKey,
      algorithm: device.key.algorithm,
    });
    const before = { statement, assertion: this.sign(by, statement) };
    this.chain = id;
    return this.add(name, device, hours, 'chain', {
      ...this.signsItself(
        device,
        code,
        hours,
        statementHash(statement).toString('hex')
      ),
      before,
    });
  }

  added(
    name: string,
    by: Device,
    hours: number,
    addedFor = 'owner',
    device = new Device()
  ) {
    const statement = this.said<AddedPasskeyStatement>({
      v: 'passkey-added-1',
      ...this.common(by, hours),
      follows: this.head(),
      newPasskey: device.key.credentialId,
      publicKey: device.key.publicKey,
      algorithm: device.key.algorithm,
      addedFor,
    });
    const proof = { statement, assertion: this.sign(by, statement) };
    return this.add(name, device, hours, 'passkey', proof, addedFor);
  }

  recovered(name: string, code: Buffer, hours: number) {
    const device = new Device();
    const statement = this.said<RecoveredPasskeyStatement>({
      v: 'passkey-recovered-1',
      follows: this.head(),
      recoveryKey: recoveryPublicKey(code, this.chain),
      chain: this.chain,
      rpId: RP_ID,
      newPasskey: device.key.credentialId,
      publicKey: device.key.publicKey,
      algorithm: device.key.algorithm,
      registrationHash: 'a'.repeat(64),
      at: time(hours).toISOString(),
    });
    return this.add(name, device, hours, 'code', {
      statement,
      signature: signWithCode(code, this.chain, statement),
    });
  }

  /** The next code, made by a passkey; `old` ends at once. */
  code(by: Device, old: Buffer, hours: number, code = newCode()) {
    const statement = this.said<NewCodeStatement>({
      v: 'recovery-code-1',
      ...this.common(by, hours),
      follows: this.head(),
      recoveryKey: recoveryPublicKey(code, this.chain),
      endedKey: recoveryPublicKey(old, this.chain),
      endedAt: time(hours).toISOString(),
    });
    this.act(statement, by);
    return code;
  }

  /** The passkey `by` keeps the branch that starts with `kept`. */
  settle(by: Device, kept: string, hours: number) {
    const { fork } = this.read();
    const statement = this.said<SettledForkStatement>({
      v: 'passkey-fork-settled-1',
      ...this.common(by, hours),
      follows: fork!.branches.find((b) => b.first === kept)!.head,
      forkAt: fork!.at!,
      kept,
      setAside: fork!.branches.map((b) => b.first).filter((b) => b !== kept),
    });
    return this.act(statement, by);
  }

  revoke(name: string, by: Device, hours: number) {
    const row = this.row(name);
    const statement = this.said<RevokedPasskeyStatement>({
      v: 'passkey-revoked-1',
      ...this.common(by, hours),
      follows: this.head(),
      revoked: row.credentialId,
    });
    this.act(statement, by);
    row.revokedAt = time(hours).toISOString();
  }
}
