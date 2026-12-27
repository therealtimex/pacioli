/**
 * Issue 310: what people answered, by number. The words are kept as the agent
 * gave them and never changed; only the owner's acts change a row (tied, put
 * aside, its text removed, who may read it, read), and whichever decision
 * showed it, and Pacioli seals it again. Like the messages the numbers have
 * no gaps: an answer that says "don't book it" can't be deleted unseen.
 */
import type { Fyo } from 'fyo';
import type { DocValueMap } from 'fyo/core/types';
import { storedKey } from '../secretInputs';
import { sameSignature } from '../signInRow';
import { SourceLink, SOURCE_LINK, SOURCE_TABLE } from '../sources/store';
import { keyed, listOf, Numbered, numbered } from './messages';
import { goesFrom, inOneGo } from './oneGo';
import type { NotTied } from './tie';
import type { AskChannel } from './viewTypes';

export const REPLY = 'AskReply';
/** - `unmatched`: the owner hasn't looked; - `putAside`: they have. */
export type ReplyState = 'tied' | 'unmatched' | 'putAside';

/** A decision on whose page it was shown. */
export interface SeenIn {
  approval: string;
  by: string;
  /** What it was tied to then, and the documents it stood beside. */
  message: string;
  about: string[];
}
export interface AskReply {
  name: string;
  replyNumber: number;
  /**
   * Whose approved address it came from; null: nobody's. It stays so when the
   * owner matches it to a message to somebody else (fromOther).
   */
  person: string | null;
  /** Tied to it; or only named by the agent, while it isn't `tied`. */
  message: string | null;
  channel: AskChannel;
  replyText: string;
  /** YYYY-MM-DD, as the agent says it. */
  replyDay: string;
  recordedAt: string;
  recordedBy: string;
  fromApproved: boolean;
  /** Whole only while the owner hasn't settled it. */
  fromAddress: string;
  fromEnd: string;
  state: ReplyState;
  why: NotTied | null;
  seenIn: SeenIn[];
  onlyOwner: boolean;
  readAt: string | null;
  /** When the owner said where it belongs; null: it was tied by itself. */
  tiedAt: string | null;
  files: SourceLink[];
}

/**
 * Whether an answer from `from` is an answer of `to`, to whom the message
 * went: the same entry, or the same person's later address that the owner has
 * approved and not taken away since. Never the other way round.
 */
export type SamePerson = (from: string | null, to: string | null) => boolean;
type Tied = Pick<AskReply, 'state' | 'person'>;
type To = { person: string } | undefined;

/** Matched by the owner, from no address that they approved for this person. */
export const fromOther = (r: Tied, m: To, same: SamePerson): boolean =>
  r.state === 'tied' && !same(r.person, m?.person ?? null);
/** Approved for this person, but the message went to another one of theirs. */
export const newAddress = (r: Tied, m: To, same: SamePerson): boolean =>
  r.state === 'tied' && r.person !== m?.person && !fromOther(r, m, same);

/** The order of the seal; the files after them. */
const FIELDS = [
  'name',
  'replyNumber',
  'person',
  'message',
  'channel',
  'replyText',
  'replyDay',
  'recordedAt',
  'recordedBy',
  'fromApproved',
  'fromAddress',
  'fromEnd',
  'state',
  'why',
  'seenIn',
  'onlyOwner',
  'readAt',
  'tiedAt',
] as const;
const FILE_FIELDS = ['fileName', 'mediaType', 'bytes', 'sha256'] as const;
type Row = Record<string, unknown>;

const sealOf = (key: string, row: Row, files: Row[]) =>
  keyed(key, 'ask-reply-1', [
    ...FIELDS.map((f) => String(row[f] ?? '')),
    ...files.map((r) => FILE_FIELDS.map((f) => String(r[f] ?? ''))),
  ]);

/** By answer, each in the order of its names. */
async function filesOf(fyo: Fyo, name?: string): Promise<Map<string, Row[]>> {
  const rows = (await fyo.db.getAllRaw(SOURCE_LINK, {
    fields: ['parent', ...FILE_FIELDS],
    filters: { parentSchemaName: REPLY, ...(name ? { parent: name } : {}) },
  })) as Row[];
  const out = new Map<string, Row[]>();
  for (const r of rows) {
    const parent = String(r.parent);
    out.set(parent, [...(out.get(parent) ?? []), r]);
  }
  for (const files of out.values())
    files.sort((a, b) => (String(a.fileName) < String(b.fileName) ? -1 : 1));
  return out;
}

function replyOf(row: Row, files: Row[]): AskReply {
  const text = (v: unknown) => (v ? String(v) : null);
  return {
    name: String(row.name),
    replyNumber: Number(row.replyNumber),
    person: text(row.person),
    message: text(row.message),
    channel: row.channel as AskChannel,
    replyText: String(row.replyText ?? ''),
    replyDay: String(row.replyDay),
    recordedAt: String(row.recordedAt),
    recordedBy: String(row.recordedBy),
    fromApproved: !!row.fromApproved,
    fromAddress: String(row.fromAddress ?? ''),
    fromEnd: String(row.fromEnd ?? ''),
    state: row.state as ReplyState,
    why: text(row.why) as NotTied | null,
    seenIn: listOf<SeenIn>(row.seenIn),
    onlyOwner: !!row.onlyOwner,
    readAt: text(row.readAt),
    tiedAt: text(row.tiedAt),
    files: files.map((f) => ({
      fileName: String(f.fileName),
      mediaType: String(f.mediaType),
      bytes: Number(f.bytes),
      sha256: String(f.sha256),
    })),
  };
}

export async function readReplies(
  fyo: Fyo,
  from: number
): Promise<Numbered<AskReply>> {
  const rows = (await fyo.db.getAllRaw(REPLY, {
    fields: [...FIELDS, 'seal'],
    orderBy: 'replyNumber',
    order: 'desc',
  })) as Row[];
  const key = rows.length ? await storedKey(fyo) : null;
  const files = rows.length ? await filesOf(fyo) : new Map<string, Row[]>();
  const theirs = (r: Row) => files.get(String(r.name)) ?? [];
  return numbered(
    rows,
    from,
    (r) => Number(r.replyNumber),
    (r) => !!key && sameSignature(sealOf(key, r, theirs(r)), r.seal),
    (r) => replyOf(r, theirs(r))
  );
}

/** Writes it with its files and seals it as it is stored then. */
export async function writeReply(
  fyo: Fyo,
  key: string,
  { files, ...r }: AskReply
): Promise<void> {
  // In one piece: between the two steps its seal doesn't fit.
  await inOneGo(fyo, async () => {
    const values: DocValueMap = { ...r, seenIn: JSON.stringify(r.seenIn) };
    const doc = (await fyo.db.exists(REPLY, r.name))
      ? await fyo.doc.getDoc(REPLY, r.name, { skipDocumentCache: true })
      : fyo.doc.getNewDoc(REPLY, { name: r.name }, false);
    const had = await filesOf(fyo, r.name);
    if ((doc.fromAddress && !r.fromAddress) || (doc.replyText && !r.replyText))
      goesFrom(fyo, REPLY);
    if ((had.get(r.name)?.length ?? 0) > files.length)
      goesFrom(fyo, SOURCE_LINK);
    await doc.setMultiple(values);
    // A list that is set is added to the rows there are.
    doc[SOURCE_TABLE] = [];
    await doc.set(
      SOURCE_TABLE,
      files.map((f) => ({ ...f }))
    );
    await doc.sync();
    const [row] = (await fyo.db.getAllRaw(REPLY, {
      fields: [...FIELDS],
      filters: { name: r.name },
    })) as Row[];
    const kept = (await filesOf(fyo, r.name)).get(r.name) ?? [];
    await doc.setMultiple({ seal: sealOf(key, row, kept) });
    await doc.sync();
  });
}

export const replyName = (n: number) => `reply-${n}`;
