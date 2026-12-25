/**
 * Issue 360: what the pages show of a company's passkeys: which there are,
 * which count, and what is wrong with them. It reads only, and says nothing
 * that opens anything: a public key and a name are no secret.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import { approvalAddress } from './approvalAddress';
import { passkeyMode, wentOnWithOlderFile } from './approvalRules';
import { codeWorks, Fork, PasskeyChain, usable } from './passkeyChain';
import { lackedLinks, passkeyRepair } from './passkeyCopy';
import { damagedWords, damageOf, readPasskeys } from './passkeys';
import type { PasskeyShown, PasskeyState } from './passkeyViewTypes';

/** The branches in what their rows say of themselves: it only helps to tell. */
async function forkOf(
  fyo: Fyo,
  chain: PasskeyChain,
  { branches, settledBy }: Fork,
  passkeys: Map<string, Record<string, unknown>>
): Promise<PasskeyState['fork']> {
  const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
  const acts = new Map(
    (
      await fyo.db.getAllRaw('ApproverAction', {
        fields: ['name', 'action', 'created'],
        filters: { name: ['in', branches.flatMap((b) => b.rows)] },
      })
    ).map((r) => [String(r.name), r])
  );
  return {
    branches: branches.map(({ first, rows }) => ({
      first,
      steps: rows.map((name) => {
        const [passkey, act] = [passkeys.get(name), acts.get(name)];
        return {
          name,
          action: text(act?.action),
          deviceName: text(passkey?.deviceName),
          at: text(passkey?.addedAt ?? act?.created),
        };
      }),
    })),
    settledBy: settledBy.flatMap((id) => chain.passkeys.get(id)?.name ?? []),
  };
}

/** What each passkey confirmed: after a lost device, what to look at. */
async function signedBy(fyo: Fyo) {
  const rows = (await fyo.db.getAllRaw('ApproverChange', {
    fields: ['name', 'route', 'member', 'passkey', 'decidedAt'],
    filters: { passkey: ['>', ''] },
    orderBy: 'name',
    order: 'desc',
  })) as Record<string, string>[];
  return (credentialId: string): PasskeyShown['signed'] =>
    rows
      .filter((r) => r.passkey === credentialId)
      .slice(0, 20)
      .map((r) => ({
        ...{ change: r.name, route: r.route, member: r.member },
        at: r.decidedAt,
      }));
}

const EVENTS = ['passkeys_put_back', 'passkey_count_went_back'];
async function eventsSince(
  fyo: Fyo,
  since: string,
  deviceOf: (passkey: unknown) => string | null
) {
  const rows = (await fyo.db.getAllRaw('ApproverAction', {
    fields: ['action', 'created', 'detail'],
    filters: { action: ['in', EVENTS], created: ['>=', since] },
    orderBy: 'created',
    order: 'desc',
  })) as { action: string; created: string; detail: string | null }[];
  const detailOf = (text: string | null) => {
    try {
      return JSON.parse(text ?? '') as { passkey?: unknown } | null;
    } catch {
      return null;
    }
  };
  return rows.map((r) => ({
    action: r.action as PasskeyState['events'][number]['action'],
    at: r.created,
    deviceName: deviceOf(detailOf(r.detail)?.passkey),
  }));
}

export async function passkeyState(
  fyo: Fyo,
  now = new Date()
): Promise<PasskeyState> {
  const chain = await readPasskeys(fyo);
  const { damaged, traces } = await damageOf(fyo, chain);
  const labels = new Map(
    (
      await fyo.db.getAllRaw(ModelNameEnum.ApproverPasskey, {
        fields: ['name', 'deviceName', 'backupEligible', 'addedAt'],
      })
    ).map((r) => [String(r.name), r])
  );
  const lacked = await lackedLinks(fyo);
  const at = now.toISOString();
  const signed = await signedBy(fyo);
  const since = new Date(now.getTime() - 30 * 24 * 3_600_000).toISOString();
  return {
    address: await approvalAddress(fyo),
    registered: chain.id !== null,
    asking: await passkeyMode(fyo),
    passkeys: [...chain.passkeys.values()]
      .map((p) => ({
        name: p.name,
        credentialId: p.credentialId,
        deviceName: String(labels.get(p.name)?.deviceName ?? ''),
        approverCredential: p.approverCredential,
        rpId: p.rpId,
        addedAt: p.addedAt,
        addedWith: p.addedWith,
        backupEligible: !!labels.get(p.name)?.backupEligible,
        revokedAt: p.revokedAt ?? null,
        halfRevoked: chain.halfRevoked.includes(p.name),
        counts: !chain.broken.length && !!usable(chain, p.credentialId, at),
        signed: signed(p.credentialId),
      }))
      .sort((a, b) => (a.name < b.name ? -1 : 1)),
    // One that has ended is none: the pages ask for a new one then.
    code: codeWorks(chain, at) ? { endsAt: chain.code!.endsAt } : null,
    codeTaken: chain.codeTaken,
    events: await eventsSince(fyo, since, (passkey) => {
      const p = [...chain.passkeys.values()].find((x) =>
        [x.name, x.credentialId].includes(String(passkey))
      );
      return p
        ? `${String(labels.get(p.name)?.deviceName ?? '')} (${p.name})`
        : null;
    }),
    damaged: damaged
      ? { reason: damaged, words: damagedWords(damaged), traces }
      : null,
    fork: chain.fork && (await forkOf(fyo, chain, chain.fork, labels)),
    onlyInCopy: lacked && {
      links: lacked.links.length,
      since: lacked.since,
      canGoBack: (await passkeyRepair(fyo)).chain !== null,
    },
    wentOn: await wentOnWithOlderFile(fyo),
  };
}
