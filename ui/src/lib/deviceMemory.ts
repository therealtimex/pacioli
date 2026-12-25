/**
 * Issue 394: what this device saw of a company the last time, and what is
 * different now. Whoever can write the company file and the copies beside it
 * can put both back; from inside them nothing tells. A device can, as it is
 * somewhere else. It only warns.
 *
 * Kept in this browser, by the page's address: hashes, numbers and names; no
 * key, code or amount.
 */
import type { DeviceState } from './device';

const KEY = 'pacioli.device.seen';

interface SeenPasskey {
  id: string;
  device: string;
  whose: string;
  revoked: boolean;
}
export interface Seen {
  company: string;
  at: string;
  record: string | null;
  /** The record's last link. */
  head: string | null;
  code: { hash: string; endsAt: string | null } | null;
  /** Codes that were replaced, by their hashes. */
  oldCodes: string[];
  passkeys: SeenPasskey[];
  /** Null: there were none. */
  rules: {
    version: number;
    hash: string;
    before: string[];
    asks: boolean;
  } | null;
  keyId: string;
}
/** By the person's sign-in and the company's id: see `placeOf`. */
export type Memory = Record<string, Seen>;

export interface Finding {
  id: string;
  /** `note`: worth a line, and nothing to answer. */
  level: 'stop' | 'attention' | 'note';
  params: Record<string, string | number>;
}

/** Two people may use one browser: what one has seen, the other hasn't. */
export const placeOf = (s: Pick<DeviceState, 'who' | 'company'>) =>
  JSON.stringify([s.who.approverCredential, s.company.id]);
const isOf = (place: string, credential: string) =>
  (JSON.parse(place) as string[])[0] === credential;

/**
 * Whether what is there can be compared. While the record is damaged no
 * passkey counts and the page says why; what was seen before is kept until
 * then. An older file that somebody went on with is compared: that is it.
 */
export const comparable = (s: Pick<DeviceState, 'damaged' | 'wentOn'>) =>
  !s.damaged || !!s.wentOn;

/** The rules in force against those seen. */
function ofRules(seen: Seen['rules'], { rules }: DeviceState['sees']) {
  const out: Finding[] = [];
  if (!seen || rules.state === 'unverified') return out;
  const params = { seen: seen.version };
  if (rules.state === 'none') {
    if (seen.asks) out.push({ id: 'rulesOff', level: 'stop', params });
    out.push({ id: 'rulesGone', level: 'stop', params });
    return out;
  }
  // By the hash: a number says nothing about what is in a version.
  if (rules.hash === seen.hash) return out;
  const now = {
    ...params,
    now: rules.version,
    at: rules.setAt,
    name: rules.setBy,
  };
  if (rules.before.includes(seen.hash))
    return [{ id: 'rulesNewer', level: 'note', params: now }] as Finding[];
  if (seen.asks && !rules.asks)
    out.push({ id: 'rulesOff', level: 'stop', params });
  out.push({
    id: seen.before.includes(rules.hash) ? 'rulesOlder' : 'rulesOther',
    level: 'stop',
    params: now,
  });
  return out;
}

/** The passkeys, each by itself. */
function ofPasskeys(seen: Seen, now: DeviceState, sameRecord: boolean) {
  const me = now.who.approverCredential;
  const isOwner = me === 'owner';
  const out: Finding[] = [];
  let others = false;
  const say = (whose: string, finding: Finding) => {
    if (isOwner || whose === me) out.push(finding);
    else others = true;
  };
  const byId = new Map(now.passkeys.map((p) => [p.credentialId, p]));
  for (const p of seen.passkeys) {
    const is = byId.get(p.id);
    const params = { device: p.device };
    if (is) {
      if (p.revoked && !is.revokedAt)
        say(p.whose, {
          id: 'revokedBack',
          level: 'stop',
          params: { ...params, passkey: is.name },
        });
    } else if (sameRecord)
      say(p.whose, { id: 'passkeyGone', level: 'stop', params });
  }
  const known = new Set(seen.passkeys.map((p) => p.id));
  if (sameRecord)
    for (const p of now.passkeys)
      if (
        !known.has(p.credentialId) &&
        !p.revokedAt &&
        (isOwner || p.approverCredential === me)
      )
        out.push({
          id: 'passkeyNew',
          level: 'attention',
          params: { device: p.deviceName, at: p.addedAt },
        });
  if (others) out.push({ id: 'othersChanged', level: 'stop', params: {} });
  return out;
}

/** What is different now, the worst first. */
export function compare(memory: Memory, now: DeviceState): Finding[] {
  const { sees } = now;
  const seen = memory[placeOf(now)];
  if (!seen) {
    const mine = Object.entries(memory)
      .filter(([place]) => isOf(place, now.who.approverCredential))
      .map(([, s]) => s);
    const same = mine.find((s) => s.record && s.record === sees.record);
    if (same)
      return [
        {
          id: 'maybeCopy',
          level: 'attention',
          params: { name: same.company },
        },
      ];
    return mine.length
      ? [
          {
            id: 'newCompany',
            level: 'attention',
            params: {
              names: [...new Set(mine.map((s) => s.company))].join(', '),
            },
          },
        ]
      : [{ id: 'firstTime', level: 'note', params: {} }];
  }

  const out: Finding[] = [];
  const stop = (id: string) => out.push({ id, level: 'stop', params: {} });
  // A record that goes on from what was seen, also under a new number.
  const goesOn = seen.head === null || sees.links.includes(seen.head);
  let sameRecord = true;
  if (!goesOn) {
    sameRecord = sees.record === seen.record;
    if (!sees.record) stop('recordGone');
    else stop(sameRecord ? 'chainBack' : 'recordOther');
  }
  out.push(...ofPasskeys(seen, now, sameRecord));
  // `code`: null if none works.
  if (
    now.code &&
    sees.code &&
    (seen.oldCodes.includes(sees.code.hash) ||
      (seen.code?.hash === sees.code.hash &&
        seen.code.endsAt !== null &&
        seen.code.endsAt !== sees.code.endsAt))
  )
    stop('codeBack');
  out.push(...ofRules(seen.rules, sees));
  if (sees.keyId !== seen.keyId)
    out.push({ id: 'keyOther', level: 'attention', params: {} });
  const rank = { stop: 0, attention: 1, note: 2 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]);
}

/** These go only once the thing itself is put right, on the same page. */
const TO_PUT_RIGHT = ['revokedBack', 'codeBack'];
/** Whether whoever is signed in can say that all of it is as they know it. */
export const canAnswer = (open: Finding[], { who }: Pick<DeviceState, 'who'>) =>
  who.approverCredential !== 'owner' ||
  !open.some((f) => TO_PUT_RIGHT.includes(f.id));

/** The memory with this company as it is now. */
export function remembered(
  memory: Memory,
  now: DeviceState,
  at: string
): Memory {
  const place = placeOf(now);
  const before = memory[place];
  const { sees } = now;
  const { rules } = sees;
  const codes = [
    ...(before?.oldCodes ?? []),
    ...(before?.code ? [before.code.hash] : []),
  ];
  return {
    ...memory,
    [place]: {
      company: now.company.name,
      at,
      record: sees.record,
      head: sees.links[sees.links.length - 1] ?? null,
      code: sees.code && { ...sees.code },
      oldCodes: [...new Set(codes)].filter((h) => h !== sees.code?.hash),
      passkeys: now.passkeys.map((p) => ({
        id: p.credentialId,
        device: p.deviceName,
        whose: p.approverCredential,
        revoked: !!p.revokedAt,
      })),
      rules:
        rules.state === 'inForce'
          ? {
              version: rules.version,
              hash: rules.hash,
              before: rules.before,
              asks: rules.asks,
            }
          : rules.state === 'none'
          ? null
          : before?.rules ?? null,
      keyId: sees.keyId,
    },
  };
}

/**
 * After a passkey was made or let in here: the newest that this device didn't
 * know is that one. Any other stays new to it.
 */
export function madeHere(memory: Memory, now: DeviceState): Memory {
  const place = placeOf(now);
  const seen = memory[place];
  if (!seen) return memory;
  const known = new Set(seen.passkeys.map((p) => p.id));
  const [made] = now.passkeys
    .filter((p) => !known.has(p.credentialId) && !p.revokedAt)
    .sort((a, b) => (a.addedAt < b.addedAt ? 1 : -1));
  if (!made) return memory;
  const passkey = {
    id: made.credentialId,
    device: made.deviceName,
    whose: made.approverCredential,
    revoked: false,
  };
  return {
    ...memory,
    [place]: { ...seen, passkeys: [...seen.passkeys, passkey] },
  };
}

const text = (v: unknown): v is string => typeof v === 'string';
const list = (v: unknown, is: (x: unknown) => boolean) =>
  Array.isArray(v) && v.every(is);
const maybe = (v: unknown, is: (x: unknown) => boolean) => v === null || is(v);
type Fields = Record<string, unknown>;
const fields = (v: unknown): v is Fields =>
  !!v && typeof v === 'object' && !Array.isArray(v);

/** As this page wrote it, or another version of the page, or something else. */
function isSeen(s: unknown): s is Seen {
  return (
    fields(s) &&
    [s.company, s.at, s.keyId].every(text) &&
    [s.record, s.head].every((v) => maybe(v, text)) &&
    maybe(s.code, (c) => fields(c) && text(c.hash) && maybe(c.endsAt, text)) &&
    list(s.oldCodes, text) &&
    list(
      s.passkeys,
      (p) =>
        fields(p) &&
        [p.id, p.device, p.whose].every(text) &&
        typeof p.revoked === 'boolean'
    ) &&
    maybe(
      s.rules,
      (r) =>
        fields(r) &&
        typeof r.version === 'number' &&
        text(r.hash) &&
        list(r.before, text) &&
        typeof r.asks === 'boolean'
    )
  );
}
function isPlace(place: string) {
  try {
    const parts = JSON.parse(place) as unknown;
    return list(parts, text) && (parts as string[]).length === 2;
  } catch {
    return false;
  }
}

/**
 * `can`: whether this browser keeps anything for the page. `lost`: something
 * was there and can't be read; what can be is still used.
 */
export function readMemory(): { memory: Memory; can: boolean; lost: boolean } {
  let kept: string | null;
  try {
    kept = window.localStorage.getItem(KEY);
  } catch {
    return { memory: {}, can: false, lost: false };
  }
  if (kept === null) return { memory: {}, can: true, lost: false };
  try {
    const all = JSON.parse(kept) as unknown;
    if (!fields(all)) return { memory: {}, can: true, lost: true };
    const good = Object.entries(all).filter(
      (e): e is [string, Seen] => isPlace(e[0]) && isSeen(e[1])
    );
    return {
      memory: Object.fromEntries(good),
      can: true,
      lost: good.length < Object.keys(all).length,
    };
  } catch {
    return { memory: {}, can: true, lost: true };
  }
}
/** Whether it was kept. */
export function keepMemory(memory: Memory): boolean {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(memory));
    return true;
  } catch {
    return false;
  }
}
