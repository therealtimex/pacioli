/**
 * #21, the wall (lead team-250d18e0, pos decision 3): agents don't sell. A
 * till session's documents are made, changed and discarded through the
 * till's routes only (the approval UI's till pages); agents read them.
 * discard_draft and the update_draft_* tools refuse them, and the draft
 * tools take no `tillSession` (their input is strict).
 */
import { Fyo } from 'fyo';
import { AgentToolError } from '../errors';

export async function assertNotTillDocument(
  fyo: Fyo,
  schemaName: string,
  name: string,
  what: string
): Promise<void> {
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
