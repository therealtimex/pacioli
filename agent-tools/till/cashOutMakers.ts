/**
 * Issue 375 (rf1's verifier, S2-1; lead's reading 2): the cash taken out at
 * a close and entered on its own has the makers of the till session: of
 * every batch of that session that names the entry, not only the latest, so
 * whoever asks again doesn't take the first one's place. Read at the
 * decision and at posting, for a request alone and in a batch.
 *
 * Imports nothing of the approvals, which read it.
 */
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';

type Row = Record<string, unknown>;
type Header = {
  cashOutLeft?: { entry?: unknown };
  alsoMadeBy?: unknown;
  countedBy?: unknown;
};

/**
 * The makers of the documents that are such entries; [] when none is;
 * null when a batch that may name one can't be read (then nobody counts
 * as not having made it).
 */
export async function cashOutMakersOf(
  fyo: Fyo,
  documents: readonly { schemaName: string; name: string }[]
): Promise<string[] | null> {
  const names = documents
    .filter((d) => d.schemaName === ModelNameEnum.JournalEntry)
    .map((d) => d.name);
  if (!names.length) return [];
  const entries = (await fyo.db.getAllRaw(ModelNameEnum.JournalEntry, {
    fields: ['name', 'referenceNumber'],
    filters: { name: ['in', names] },
  })) as Row[];
  const named = entries.filter((e) => e.referenceNumber);
  if (!named.length) return [];
  const sessions = [...new Set(named.map((e) => String(e.referenceNumber)))];
  const batches = (await fyo.db.getAllRaw('AgentApprovalBatch', {
    fields: ['draftedBy', 'till'],
    filters: { tillSession: ['in', sessions] },
  })) as Row[];
  const ours = new Set(named.map((e) => String(e.name)));
  const makers: string[] = [];
  for (const b of batches) {
    let header: Header | null;
    try {
      header = JSON.parse(String(b.till ?? 'null')) as Header | null;
    } catch {
      return null;
    }
    const entry = header?.cashOutLeft?.entry;
    if (typeof entry !== 'string' || !ours.has(entry)) continue;
    for (const m of [b.draftedBy, header?.alsoMadeBy, header?.countedBy])
      if (typeof m === 'string' && m) makers.push(m);
  }
  return makers;
}
