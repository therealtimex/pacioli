/**
 * #21, the wall (lead team-250d18e0, pos decision 3): agents don't sell. A
 * till session's documents are made, changed and discarded through the
 * till's routes only (the approval UI's till pages); agents read them.
 * discard_draft and the update_draft_* tools refuse them, and the draft
 * tools take no `tillSession` (their input is strict).
 */
import { Fyo } from 'fyo';
import { cashOutLeftOf } from 'models/inventory/Point of Sale/tillSessionCore';
import { ModelNameEnum } from 'models/types';
import { AgentToolError } from '../errors';
import { cashOutEntryState } from './cashOutEntry';

export async function assertNotTillDocument(
  fyo: Fyo,
  schemaName: string,
  name: string,
  what: string
): Promise<void> {
  await assertNotCashOutLeft(fyo, schemaName, name);
  if (!fyo.getField(schemaName, 'tillSession')) return;
  const rows = (await fyo.db.getAllRaw(schemaName, {
    fields: ['tillSession'],
    filters: { name },
  })) as { tillSession?: string | null }[];
  const session = rows[0]?.tillSession;
  if (!session) return;
  throw new AgentToolError(
    'CONFLICT',
    `${schemaName} ${name} belongs to till session ${session}; ${what} through the till (the approval UI's till pages), not by an agent. Agents read till sessions (list_till_sessions, get_till_session). Nothing was changed.`,
    {
      field: 'name',
      reason: 'TILL_SESSION_DOCUMENTS',
      draftCode: 'DRAFT_IN_TILL_SESSION',
      tillSession: session,
    }
  );
}

/**
 * Agent-dev's reading 3, S3: what discarding a rejected cash-out entry
 * leaves behind, in the wall's words and in discard_draft's result.
 */
export const CASH_OUT_NO_ENTRY_WORDS =
  "Don't discard it on your own: the cash taken out then has no entry, and the till's cash account in the books stays higher than the drawer. Tell the Human; their accountant decides how it is booked.";

/**
 * The till session whose signed header names this journal entry as its
 * cash-out entered on its own, and that cash-out; null for any other
 * document (agent-dev's reading 3: discard_draft's result says it).
 */
export async function cashOutLeftNaming(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<{
  session: string;
  left: { account: string; amount: string; entry: string };
} | null> {
  if (schemaName !== ModelNameEnum.JournalEntry) return null;
  const [row] = (await fyo.db.getAllRaw(schemaName, {
    fields: ['referenceNumber'],
    filters: { name },
  })) as { referenceNumber?: string | null }[];
  const session = row?.referenceNumber;
  if (!session || !(await fyo.db.exists(ModelNameEnum.TillSession, session)))
    return null;
  const left = await cashOutLeftOf(fyo, session);
  return left?.entry === name ? { session, left } : null;
}

/**
 * Issue 375 (lead, reading-lead-code-1.md point 5): the cash taken out at a
 * close and entered on its own is walled as the closing entry is, while a
 * session names it in its signed header: its `referenceNumber` says which
 * session, and that session's header has to name it, so a copied number
 * walls nothing. The owner can reject it, on the record.
 */
async function assertNotCashOutLeft(
  fyo: Fyo,
  schemaName: string,
  name: string
): Promise<void> {
  const named = await cashOutLeftNaming(fyo, schemaName, name);
  if (!named) return;
  const { session, left } = named;
  // Lead's reading 2, S3-3: once the session has posted, an entry the owner
  // rejected can go (its number recorded); the session's page then says
  // that this money has no entry. This opens the wall for discarding only
  // because no agent tool changes a journal entry's draft (lead, reading 2):
  // if such a tool ever comes, this place has to tell changing it from
  // discarding it, and keep the wall for a change.
  const [s] = (await fyo.db.getAllRaw(ModelNameEnum.TillSession, {
    fields: ['status'],
    filters: { name: session },
  })) as { status?: unknown }[];
  const rejected = (await cashOutEntryState(fyo, name)) === 'rejected';
  if (s?.status === 'posted' && rejected) return;
  throw new AgentToolError(
    'CONFLICT',
    `${schemaName} ${name} is the cash taken out at the close of till session ${session} (${left.amount} to ${left.account}), entered on its own: an agent can't change or discard it while the session names it. It needs an approval; the owner can reject it. Once the session has posted, a rejected one can be discarded. ${CASH_OUT_NO_ENTRY_WORDS} Nothing was changed.`,
    {
      field: 'name',
      reason: 'TILL_SESSION_DOCUMENTS',
      draftCode: 'DRAFT_IN_TILL_SESSION',
      tillSession: session,
      cashOutLeft: left,
    }
  );
}
