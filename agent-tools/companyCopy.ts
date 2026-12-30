/**
 * Issue 376: a company file marked as a copy, so that nobody takes it for the
 * books.
 *
 * - The mark is in the company file (SystemSettings.companyCopy) and goes
 *   where the file goes. Only the acts below write it, each recorded; no
 *   agent tool has the field, and the model refuses any other change of it.
 * - A marked file sends nothing. `read`: nothing is drafted, approved or
 *   posted in it. `try`: as in any company.
 * - What was here before is kept beside the file (`PlaceMemory`;
 *   server/companyCopyPlace.ts). A copy in the books' place, or an unmarked
 *   file in a copy's place, is `undecided`: read only, and it sends nothing,
 *   until the owner decides.
 * - What is approved in a copy must be worth nothing in the books. So `try`
 *   holds only with both keys that were made for this copy, and not with
 *   passkeys: a copy has the books' chain of them. And a file that is made the
 *   books gets other keys than any copy has.
 * - It only refuses more. No other check asks for the mark, and what can't be
 *   read counts as read only.
 */
import { randomBytes } from 'crypto';
import { Fyo } from 'fyo';
import { withDbTransaction } from 'models/dbTransaction';
import { ModelNameEnum } from 'models/types';
import type { QueryFilter } from 'utils/db/types';
import { agentToken, approverToken, keyIdFor } from './approvals';
import { currentCompanyId } from './companyContext';
import { AgentToolError, validationError } from './errors';
import { dateToISO } from './money';
import { COPY_NEED, needVersion } from './needVersion';
import { endCeremonies } from './passkeyCeremonies';
import { besideTheQueue, lastRead } from './lastRead';
import { anyPasskeyIn } from './passkeys';
import { APPROVER_ACTION, recordApproverAction } from './selfApproval';
import type {
  CompanyCopyView,
  InCopyView,
  PostedAsCopyView,
} from './viewTypes';

export const COMPANY_COPY = 'companyCopy';

export type CopyDocuments = 'try' | 'read';

export interface CopyMark {
  id: string;
  name: string;
  reason: string;
  by: string;
  at: string;
  documents: CopyDocuments;
  /** `keyIdFor` of the keys when it was marked: whoever still has one is told. */
  cameWith: string[];
  /**
   * The same of the approver's and the agent's key that were made for this
   * copy, in this file (`keysOfCopy`). None yet: empty.
   */
  ownKeys: string[];
}

/** What was at this place last. */
export type Place =
  | { was: 'books' }
  /** `ownKeys`: those in use here that were made for a copy. */
  | { was: 'copy'; id: string; name: string; ownKeys: string[] }
  | { was: 'nothing' | 'unreadable' };

export interface PlaceMemory {
  /** Undefined: nowhere to keep it (a company in memory). */
  read(companyId: string): Place | undefined;
  write(companyId: string, place: Place): void;
}
let memory: PlaceMemory | null = null;
export function setPlaceMemory(m: PlaceMemory | null): void {
  memory = m;
}

export type Undecided =
  | 'copyInBooksPlace'
  | 'booksInCopyPlace'
  | 'placeUnreadable'
  | 'markUnreadable';

export interface CopyState {
  mark: CopyMark | null;
  /** What was here before, where the owner has to decide or look. */
  before: Place | null;
  undecided: Undecided | null;
  /** Nothing is drafted, approved or posted. */
  readOnly: boolean;
  /** No e-invoice goes out, and none is asked about. */
  sendsNothing: boolean;
  /** Why `try`, though chosen, isn't in force. */
  waitsFor: 'keys' | 'passkeys' | null;
}

/** The mark in the file; 'unreadable' when there is something else. */
async function markIn(fyo: Fyo): Promise<CopyMark | 'unreadable' | null> {
  const rows = await fyo.db.getSingleValues({
    fieldname: COMPANY_COPY,
    parent: ModelNameEnum.SystemSettings,
  });
  const text = rows[0]?.value;
  if (text === null || text === undefined || text === '') return null;
  try {
    const m = JSON.parse(String(text)) as Partial<CopyMark> | null;
    const whole =
      m &&
      [m.id, m.name, m.reason, m.by, m.at].every(
        (v) => typeof v === 'string'
      ) &&
      (m.documents === 'try' || m.documents === 'read') &&
      [m.cameWith, m.ownKeys].every(
        (l) => Array.isArray(l) && l.every((k) => typeof k === 'string')
      );
    return whole ? (m as CopyMark) : 'unreadable';
  } catch {
    return 'unreadable';
  }
}

function placeNow(): Place | undefined {
  try {
    return memory?.read(currentCompanyId());
  } catch {
    return { was: 'unreadable' };
  }
}
const remember = (place: Place) => memory?.write(currentCompanyId(), place);
const keysNow = (): string[] =>
  [approverToken(), agentToken()]
    .filter((k): k is string => !!k)
    .map((k) => keyIdFor(k));

/**
 * Both keys in use were made for this copy. Any other may be the books', also
 * one that the books got after this file was marked, so with it the copy is
 * read only: an approval is signed with the approver's key.
 */
const hasOwnKeys = (mark: CopyMark): boolean =>
  mark.ownKeys.length === 2 && keysNow().join() === mark.ownKeys.join();

/**
 * Those of the keys in use that were made for a copy: the one in this file, or
 * one that was here before. An earlier or another file of that copy may be
 * tried with them, so the books can't have them.
 */
function keysOfCopies(mark: CopyMark | null, before: Place | null): string[] {
  const made = [
    ...(mark?.ownKeys ?? []),
    ...(before?.was === 'copy' ? before.ownKeys : []),
  ];
  return keysNow().filter((k) => made.includes(k));
}
const placeOf = (mark: CopyMark | null, before: Place | null): Place =>
  mark
    ? {
        was: 'copy',
        id: mark.id,
        name: mark.name,
        ownKeys: keysOfCopies(mark, before),
      }
    : { was: 'books' };

/** Made the books, this file has to get new keys. */
export const booksNeedNewKeys = (s: CopyState): boolean =>
  keysOfCopies(s.mark, s.before).length > 0;

/** What the file says; its passkeys only where they decide something. */
async function inFile(fyo: Fyo) {
  const found = await markIn(fyo);
  const isTried =
    !!found && found !== 'unreadable' && found.documents === 'try';
  return { found, passkeys: isTried && (await anyPasskeyIn(fyo)) };
}

/** Of the request's company, `fyo` its open file. */
export async function companyCopy(fyo: Fyo): Promise<CopyState> {
  const { found, passkeys } = await lastRead(fyo, 'copy', () => inFile(fyo));
  const before = placeNow() ?? null;
  const mark = found === 'unreadable' ? null : found;
  const undecided: Undecided | null =
    found === 'unreadable'
      ? 'markUnreadable'
      : before?.was === 'unreadable'
      ? 'placeUnreadable'
      : mark &&
        (before?.was === 'books' ||
          (before?.was === 'copy' && before.id !== mark.id))
      ? 'copyInBooksPlace'
      : !mark && before?.was === 'copy'
      ? 'booksInCopyPlace'
      : null;
  const here = placeOf(mark, before);
  if (
    !undecided &&
    !besideTheQueue(fyo) &&
    (before?.was === 'nothing' ||
      (before?.was === 'copy' &&
        here.was === 'copy' &&
        here.ownKeys.some((k) => !before.ownKeys.includes(k))))
  ) {
    // The first look at a file here, or a stop came between the file and the
    // note (`act`). Failing, the next look writes it.
    try {
      remember(here);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[pacioli] could not note what company file is here: ${
          (error as Error).message
        }`
      );
    }
  }
  const waitsFor =
    mark?.documents !== 'try'
      ? null
      : passkeys
      ? 'passkeys'
      : hasOwnKeys(mark)
      ? null
      : 'keys';
  return {
    mark,
    before,
    undecided,
    readOnly: !!undecided || mark?.documents === 'read' || !!waitsFor,
    sendsNothing: !!mark || !!undecided,
    waitsFor,
  };
}

/* ---- what is told ---- */

/** The first four of its id: two copies can have one name. */
export const shortId = (id: string) => id.slice(0, 4);

/** For an answer; null for the books. */
export function copyView(s: CopyState): CompanyCopyView | null {
  if (!s.mark && !s.undecided) return null;
  const { mark, before } = s;
  return {
    id: mark ? shortId(mark.id) : null,
    name: mark?.name ?? null,
    documents: s.readOnly ? 'read' : 'try',
    ...(s.undecided ? { undecided: s.undecided } : {}),
    ...(s.undecided === 'booksInCopyPlace' && before?.was === 'copy'
      ? { before: { id: shortId(before.id), name: before.name } }
      : {}),
    ...(s.waitsFor ? { waitsFor: s.waitsFor } : {}),
  };
}

/** For the agent's two first answers: why and when it was marked. */
export async function markedAsCopy(
  fyo: Fyo
): Promise<{ markedAsCopy?: { reason: string; at: string } }> {
  const { mark } = await companyCopy(fyo);
  return mark ? { markedAsCopy: { reason: mark.reason, at: mark.at } } : {};
}

const NOT_ELSEWHERE =
  "Tell the Human. Don't do it in another company instead, and don't ask for the copy to be set to try, unless the Human says so.";
const OWNER_DECIDES =
  "Only the owner decides this, in Settings. Tell them both choices (keep it as a copy, or make this file the books) and don't recommend one. Don't do it in another company instead.";
const LOOKED_AT = "Tell the Human, and don't do it in another company instead.";

/** What holds, for anybody; what an agent does about it is `ADVICE`. */
const UNDECIDED: Record<Undecided, string> = {
  copyInBooksPlace:
    'This company file is marked as a copy, and it is in the place where another file was. Until the owner decides in Settings whether it is a copy or the books, it is read only and sends nothing.',
  booksInCopyPlace:
    "This company file isn't marked as a copy, and it is in the place where a copy was. Until the owner decides in Settings whether it is a copy or the books, it is read only and sends nothing.",
  placeUnreadable:
    "Pacioli can't read its note of which company file was here before (company-copy.json, beside the company file), so this file is read only and sends nothing. Whoever looks after this computer has to look at that note.",
  markUnreadable:
    "This company file says that it is a copy, in a form that Pacioli can't read, so it is read only and sends nothing. Whoever looks after this computer has to look at it.",
};
const ADVICE: Record<Undecided, string> = {
  copyInBooksPlace: OWNER_DECIDES,
  booksInCopyPlace: OWNER_DECIDES,
  placeUnreadable: LOOKED_AT,
  markUnreadable: LOOKED_AT,
};

const WAITS = {
  keys: ' Documents can be tried in it once it has keys of its own: the owner replaces them in Settings.',
  passkeys:
    " Documents can't be tried in it, because it has passkeys: what is approved with one here would hold in the books too.",
};

/**
 * Throws when nothing may be drafted, approved or posted in this file. A page
 * asks before the sign-in is checked, so its words don't name the copy.
 */
export function refuseReadOnlyCopy(
  s: CopyState,
  to: 'agent' | 'page' = 'agent'
): void {
  if (!s.readOnly) return;
  const agent = to === 'agent';
  const what = s.undecided
    ? UNDECIDED[s.undecided]
    : `This company file is ${
        agent ? `the copy "${s.mark!.name}"` : 'a copy'
      }, read only: nothing is drafted, approved or posted in it, and no comparison is kept in it.${
        s.waitsFor ? WAITS[s.waitsFor] : ''
      }`;
  const advice = s.undecided ? ADVICE[s.undecided] : NOT_ELSEWHERE;
  throw new AgentToolError(
    'COMPANY_COPY_READ_ONLY',
    `${what}${agent ? ` ${advice}` : ''} Nothing was saved.`,
    s.undecided
      ? { reason: 'UNDECIDED', undecided: s.undecided }
      : { reason: 'READ_ONLY' }
  );
}

/** Throws when no e-invoice may go out of this file; only the owner asks. */
export function refuseToSend(s: CopyState): void {
  if (!s.sendsNothing) return;
  throw new AgentToolError(
    'COMPANY_COPY_SENDS_NOTHING',
    s.undecided
      ? `${UNDECIDED[s.undecided]} Nothing was sent.`
      : `This company file is the copy "${
          s.mark!.name
        }": no e-invoice is ever sent from it. Nothing was sent.`,
    { reason: s.undecided ? 'UNDECIDED' : 'COPY' }
  );
}

/**
 * Passkeys are only revoked in it. An unmarked file in a copy's place may be
 * the books: its links are theirs.
 */
export const passkeysInBooks = (s: CopyState): boolean =>
  !!s.mark || s.undecided === 'markUnreadable';

/** Throws where a passkey, or a way to one, would be added to a copy. */
export function refusePasskeyInCopy(s: CopyState): void {
  if (!passkeysInBooks(s)) return;
  throw new AgentToolError(
    'COMPANY_COPY_PASSKEYS_IN_BOOKS',
    'This company file is a copy. Passkeys and recovery codes are added in your books, not in a copy: one added here would count in the books too. Nothing was changed.',
    { reason: 'COPY' }
  );
}

/** Said before a passkey is revoked in a copy, and after. */
export const REVOKED_HERE_ONLY =
  'This revokes it in this copy only. The books still accept it until you revoke it there too.';

/** A time in which this file was a copy, until the owner made it the books. */
interface TimeAsCopy {
  from: string;
  until: string;
  posted: number;
  lastDate: string | null;
}

/** The newest first; none for a file that never was a copy. */
async function timesAsCopy(fyo: Fyo): Promise<TimeAsCopy[]> {
  const rows = (await fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['created', 'detail'],
    filters: { action: 'unmark_company_copy' },
    orderBy: 'created',
    order: 'desc',
  })) as { created: string; detail: string }[];
  return rows.flatMap((r) => {
    const d = JSON.parse(r.detail) as Partial<TimeAsCopy> & {
      markedAt?: string;
    };
    // An unmarked file the owner said is the books never was a copy.
    if (!d.markedAt) return [];
    return [
      {
        from: d.markedAt,
        until: new Date(r.created).toISOString(),
        posted: d.posted ?? 0,
        lastDate: d.lastDate ?? null,
      },
    ];
  });
}

/**
 * Said for good once a copy was made the books: what was posted meanwhile was
 * perhaps only tried. Null for a file that never was one. A later time in
 * which nothing was posted doesn't hide it.
 */
export async function wasCopy(
  fyo: Fyo
): Promise<Omit<TimeAsCopy, 'from'> | null> {
  const times = await timesAsCopy(fyo);
  const said = times.find((x) => x.posted) ?? times[0];
  if (!said) return null;
  const { until, posted, lastDate } = said;
  return { until, posted, lastDate };
}

interface PostedDocument {
  schemaName: string;
  name: string;
  date: string;
  posted: boolean;
  cancelled: boolean;
}
/** Their cancel takes the stock rows away and may leave no accounting rows. */
const STOCK_DOCUMENTS = [
  ModelNameEnum.StockMovement,
  ModelNameEnum.Shipment,
  ModelNameEnum.PurchaseReceipt,
];

/**
 * The documents that were posted or cancelled in a time, or only `of`: by
 * their accounting rows and their stock rows (a transfer has no others).
 */
export async function postedBetween(
  fyo: Fyo,
  { from, until }: { from: string; until?: string },
  of?: { schemaName: string; name: string }
): Promise<PostedDocument[]> {
  const between = until ? ['>=', from, '<=', until] : ['>=', from];
  const read = async (schemaName: string, fields: string[], filters: object) =>
    (await fyo.db.getAllRaw(schemaName, {
      fields,
      filters: { ...filters } as QueryFilter,
    })) as Record<string, unknown>[];
  const found = new Map<string, PostedDocument>();
  const add = (
    schemaName: string,
    name: string,
    date: unknown,
    how: 'posted' | 'cancelled'
  ) => {
    const key = `${schemaName}\0${name}`;
    const doc = found.get(key) ?? {
      schemaName,
      name,
      date: dateToISO(date) ?? '',
      posted: false,
      cancelled: false,
    };
    doc[how] = true;
    found.set(key, doc);
  };
  const ofRows = of
    ? { referenceType: of.schemaName, referenceName: of.name }
    : {};
  const fields = ['referenceType', 'referenceName', 'date'];
  for (const [table, more] of [
    [ModelNameEnum.AccountingLedgerEntry, ['reverts']],
    [ModelNameEnum.StockLedgerEntry, []],
  ] as [string, string[]][])
    for (const r of await read(table, [...fields, ...more], {
      ...ofRows,
      created: between,
    }))
      add(
        r.referenceType as string,
        r.referenceName as string,
        r.date,
        r.reverts ? 'cancelled' : 'posted'
      );
  for (const schemaName of STOCK_DOCUMENTS) {
    if (of && of.schemaName !== schemaName) continue;
    // A cancelled document isn't changed any more.
    for (const r of await read(schemaName, ['name', 'date', 'created'], {
      ...(of ? { name: of.name } : {}),
      cancelled: true,
      modified: between,
    })) {
      const name = r.name as string;
      add(schemaName, name, r.date, 'cancelled');
      if (new Date(r.created as string) >= new Date(from))
        add(schemaName, name, r.date, 'posted');
    }
  }
  return [...found.values()];
}

/** The owner's Home says it for so long; Settings and the document for good. */
const ON_HOME_DAYS = 30;

/** What the owner's pages say of it: null unless something was posted. */
export async function postedAsCopy(
  fyo: Fyo,
  now = new Date()
): Promise<PostedAsCopyView | null> {
  let until = '';
  const found = new Map<string, PostedDocument>();
  // By the rows, not by the count that was recorded: before v0.4.65 that one
  // knew no stock transfers.
  for (const time of await timesAsCopy(fyo))
    for (const doc of await postedBetween(fyo, time)) {
      until ||= time.until;
      const key = `${doc.schemaName}\0${doc.name}`;
      const known = found.get(key);
      if (!known) found.set(key, doc);
      else {
        known.posted ||= doc.posted;
        known.cancelled ||= doc.cancelled;
      }
    }
  if (!until) return null;
  const documents = [...found.values()].sort(
    (a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name)
  );
  const days = (now.getTime() - Date.parse(until)) / 86_400_000;
  return {
    until,
    count: documents.length,
    documents,
    onHome: days <= ON_HOME_DAYS,
  };
}

/** For a document's own page: posted or cancelled while this was a copy. */
export async function withInCopy(
  fyo: Fyo,
  of: { schemaName: string; name: string }
): Promise<{ inCopy?: InCopyView }> {
  for (const time of await timesAsCopy(fyo)) {
    const [doc] = await postedBetween(fyo, time, of);
    if (doc)
      return {
        inCopy: {
          until: time.until,
          posted: doc.posted,
          cancelled: doc.cancelled,
        },
      };
  }
  return {};
}

/* ---- the owner's acts ---- */

export interface CopyAct {
  approverId: string;
  approverKind: 'human' | 'delegate';
  reason: string;
}

/** Past the model, which refuses every other change; then the open one. */
async function store(fyo: Fyo, mark: CopyMark | null): Promise<void> {
  await fyo.db.update(ModelNameEnum.SystemSettings, {
    // Empty: a setting's value can't be stored as null.
    [COMPANY_COPY]: mark ? JSON.stringify(mark) : '',
  });
}
const refresh = (fyo: Fyo, mark: CopyMark | null) =>
  fyo.singles.SystemSettings?.set(
    COMPANY_COPY,
    mark ? JSON.stringify(mark) : null
  );

function textOf(value: unknown, field: string, most: number): string {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || text.length > most || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(text))
    throw validationError([
      { field, message: `one line of 1 to ${most} characters` },
    ]);
  return text;
}
function documentsOf(value: unknown): CopyDocuments {
  if (value === 'try' || value === 'read') return value;
  throw validationError([{ field: 'documents', message: 'try or read' }]);
}

const conflict = (message: string, reason: string) =>
  new AgentToolError('CONFLICT', `${message} Nothing was changed.`, { reason });

/** What can't be read is for whoever looks after the computer. */
function refuseUnreadable(s: CopyState): void {
  if (s.undecided === 'placeUnreadable' || s.undecided === 'markUnreadable')
    throw conflict(UNDECIDED[s.undecided], s.undecided);
}

async function refuseTryWithPasskeys(
  fyo: Fyo,
  documents: CopyDocuments
): Promise<void> {
  if (documents === 'try' && (await anyPasskeyIn(fyo)))
    throw conflict(
      'This company has passkeys, so its copy can only be read: what is approved with a passkey in a copy would hold in the books too.',
      'PASSKEYS'
    );
}

/**
 * The file first, then the note of what is here: a stop between the two only
 * makes Pacioli ask the owner once.
 */
async function act(
  fyo: Fyo,
  by: CopyAct,
  action: string,
  before: CopyState,
  mark: CopyMark | null,
  more: { detail?: Record<string, unknown>; write?: () => Promise<object> } = {}
): Promise<CopyState> {
  await withDbTransaction(fyo, async () => {
    if (mark) await needVersion(fyo, COPY_NEED);
    const did = (await more.write?.()) ?? {};
    if (!mark) await fyo.db.ledgerSays('made the books');
    await store(fyo, mark);
    const said = (m: CopyMark | null) =>
      m && { id: m.id, name: m.name, documents: m.documents };
    await recordApproverAction(fyo, {
      action,
      ...by,
      detail: {
        before: said(before.mark),
        after: said(mark),
        ...(before.undecided ? { undecided: before.undecided } : {}),
        ...more.detail,
        ...did,
      },
    });
  });
  await refresh(fyo, mark);
  if (mark) endCeremonies(fyo);
  remember(placeOf(mark, before.before));
  return companyCopy(fyo);
}

const newMark = (
  by: CopyAct,
  name: string,
  documents: CopyDocuments
): CopyMark => ({
  id: randomBytes(8).toString('hex'),
  name,
  reason: by.reason,
  by: by.approverId,
  at: new Date().toISOString(),
  documents,
  cameWith: keysNow(),
  ownKeys: [],
});

export async function markCompanyCopy(
  fyo: Fyo,
  asked: { name?: unknown; documents?: unknown },
  by: CopyAct
): Promise<CopyState> {
  const name = textOf(asked.name, 'name', 60);
  const documents = documentsOf(asked.documents);
  const now = await companyCopy(fyo);
  refuseUnreadable(now);
  if (now.mark)
    throw conflict(
      `This company file is marked as the copy "${now.mark.name}" already.`,
      'MARKED'
    );
  await refuseTryWithPasskeys(fyo, documents);
  return act(fyo, by, 'mark_company_copy', now, newMark(by, name, documents));
}

/** Its name, or whether documents may be tried in it. */
export async function changeCompanyCopy(
  fyo: Fyo,
  asked: { name?: unknown; documents?: unknown },
  by: CopyAct
): Promise<CopyState> {
  const now = await companyCopy(fyo);
  refuseUnreadable(now);
  if (!now.mark || now.undecided)
    throw conflict(
      now.undecided
        ? UNDECIDED[now.undecided]
        : "This company file isn't marked as a copy.",
      now.undecided ? 'UNDECIDED' : 'NOT_MARKED'
    );
  if (asked.name === undefined && asked.documents === undefined)
    throw validationError([
      { field: 'name', message: 'give a name, or documents' },
    ]);
  const mark: CopyMark = {
    ...now.mark,
    ...(asked.name !== undefined
      ? { name: textOf(asked.name, 'name', 60) }
      : {}),
    ...(asked.documents !== undefined
      ? { documents: documentsOf(asked.documents) }
      : {}),
  };
  if (asked.documents !== undefined)
    await refuseTryWithPasskeys(fyo, mark.documents);
  return act(fyo, by, 'change_company_copy', now, mark);
}

/**
 * The keys that were just made for the copy `id`, noted in its mark. The keys
 * are in their files already: a stop before this leaves it read only, and they
 * can be made again.
 */
export async function keysOfCopy(
  fyo: Fyo,
  id: string,
  keys: { approverToken: string; agentToken: string },
  by: CopyAct,
  /** How they were shown, for the record (a release used up). */
  shown: Record<string, unknown> = {}
): Promise<CopyState> {
  const now = await companyCopy(fyo);
  const mark = now.mark?.id === id ? now.mark : null;
  if (!mark)
    // Its mark was taken off in this moment. The keys are new all the same.
    await recordApproverAction(fyo, {
      action: 'new_keys_company_copy',
      ...by,
      detail: { id, ...shown },
    });
  return mark
    ? act(
        fyo,
        by,
        'new_keys_company_copy',
        now,
        {
          ...mark,
          ownKeys: [keys.approverToken, keys.agentToken].map(keyIdFor),
        },
        { detail: shown }
      )
    : now;
}

/**
 * The owner's answer where a file isn't the one that was here: it is a copy,
 * and read only until the owner says otherwise. An unmarked one is marked
 * then, as the copy that was here is called.
 */
export async function keepAsCopy(fyo: Fyo, by: CopyAct): Promise<CopyState> {
  const now = await companyCopy(fyo);
  refuseUnreadable(now);
  if (!now.undecided)
    throw conflict('There is nothing to decide about this file.', 'DECIDED');
  const name = now.before?.was === 'copy' ? now.before.name : '';
  return act(
    fyo,
    by,
    'keep_company_copy',
    now,
    now.mark ? { ...now.mark, documents: 'read' } : newMark(by, name, 'read')
  );
}

/**
 * This file is the books: a mark goes. `release` does what has to be done to
 * the company with it, in the same transaction, and says so for the record. It
 * gets no mark where the file had none: other books than were here before.
 *
 * Where a copy knows the keys in use, `replaceKeys` makes both anew first, or
 * throws: then nothing is changed. A stop after it leaves a copy that can only
 * be read, never books with a copy's keys. With passkeys it is refused: whoever
 * has the owner's key alone can't shut the owner out, and a change that a phone
 * signs answers there, where no key may be shown.
 */
export async function makeTheBooks(
  fyo: Fyo,
  by: CopyAct,
  release: (mark: CopyMark | null) => Promise<object>,
  /** Returns how they were shown, for the record (a release used up). */
  replaceKeys: () => Record<string, unknown> | void
): Promise<CopyState> {
  const now = await companyCopy(fyo);
  refuseUnreadable(now);
  const { mark } = now;
  if (!mark && !now.undecided)
    throw conflict("This company file isn't marked as a copy.", 'NOT_MARKED');
  const newKeys = booksNeedNewKeys(now);
  let shown: Record<string, unknown> = {};
  if (newKeys) {
    if (await anyPasskeyIn(fyo))
      throw conflict(
        "A copy knows the keys in use here, and this file has passkeys, so Pacioli doesn't replace them itself. Make a new approver key and a new agent key by hand (docs/getting-started.md), start Pacioli again and make this file the books then.",
        'COPY_KEYS'
      );
    shown = replaceKeys() ?? {};
  }
  return act(fyo, by, 'unmark_company_copy', now, null, {
    detail: {
      ...(mark ? { markedAt: mark.at } : {}),
      ...(newKeys ? { newKeys } : {}),
      ...shown,
    },
    write: () => release(mark),
  });
}
