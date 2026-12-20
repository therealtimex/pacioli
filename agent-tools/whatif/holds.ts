/**
 * Issue 234 round 3 (RFC research/advisory/10 §5; plan team/task/fp3/plan.md
 * Q5; lead's L-3): a what-if copy that a draft budget was promoted from is
 * held as that budget's evidence.
 *
 * A copy is held while a Budget in the books with status `draft` names it in
 * `fromWhatIf.copyId`. While held, its file stays byte-identical to the
 * budget's `copySha256`: no post, cancel, refresh, delete or expiry, and its
 * reads go through a snapshot (snapshot.ts), never an open in place. The
 * hold ends when no draft names it: approved (official), discarded, or
 * changed by set_budget (which clears fromWhatIf). The budget never depends
 * on the copy: its lines are its own.
 */
import type { Fyo } from 'fyo';
import { BUDGET, readFromWhatIf } from '../budgets/budgets';
import { AgentToolError } from '../errors';

/** Every held copy id, with the draft budgets naming it (sorted). */
export async function heldCopies(books: Fyo): Promise<Map<string, string[]>> {
  const rows = (await books.db.getAllRaw(BUDGET, {
    fields: ['name', 'status', 'fromWhatIf'],
    filters: { status: 'draft' },
    orderBy: 'name',
    order: 'asc',
  })) as { name: string; status: string; fromWhatIf: unknown }[];
  const out = new Map<string, string[]>();
  for (const r of rows) {
    if (r.status !== 'draft') continue;
    const from = readFromWhatIf(r.fromWhatIf);
    if (!from || typeof from === 'string') continue;
    out.set(from.copyId, [...(out.get(from.copyId) ?? []), r.name]);
  }
  return out;
}

/** The draft budgets holding `copyId`; empty when it isn't held. */
export async function copyHolds(books: Fyo, copyId: string): Promise<string[]> {
  return (await heldCopies(books)).get(copyId) ?? [];
}

export type HeldAction = 'deleted' | 'refreshed' | 'changed';

const quoted = (names: string[]) => names.map((n) => `"${n}"`).join(', ');

/** The refusal of a change to a held copy (CONFLICT, WHATIF_HELD). */
export function heldError(
  copyId: string,
  budgets: string[],
  action: HeldAction
): AgentToolError {
  const which = `${
    budgets.length > 1 ? 'Draft budgets' : 'Draft budget'
  } ${quoted(budgets)} ${budgets.length > 1 ? 'were' : 'was'}`;
  return new AgentToolError(
    'CONFLICT',
    `${which} made from what-if copy "${copyId}"; the copy is kept as ${
      budgets.length > 1 ? 'their' : 'its'
    } evidence until ${
      budgets.length > 1 ? 'each budget' : 'that budget'
    } is approved or discarded, so it isn't ${action} (WHATIF_HELD). Make a new copy to keep planning.${
      action === 'refreshed'
        ? ' To bring this copy up to date, approve or discard the draft first.'
        : ''
    }`,
    { reason: 'WHATIF_HELD', field: 'copyId', copyId, heldBy: budgets }
  );
}

/** Refuses a change to `copyId` while a draft holds it. */
export async function assertNotHeld(
  books: Fyo,
  copyId: string,
  action: HeldAction
): Promise<void> {
  const budgets = await copyHolds(books, copyId);
  if (budgets.length) throw heldError(copyId, budgets, action);
}
