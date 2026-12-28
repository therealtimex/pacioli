/**
 * Issue 413: credit and debit notes whose total Frappe Books worked out
 * wrongly. The owner's only; the agent reads them with get_note_totals.
 *
 *   GET  /api/note-totals          { notes }, with those answered already
 *   POST /api/note-totals/answer   { notes: [{ schemaName, note, state }],
 *                                  answer, approverId, reason }: the owner's
 *                                  word on them, or `open` to take it back
 *
 * Nothing is posted by it. The rules are in agent-tools/noteTotalsOwner.ts.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import { BOOKS_MARK_HEADER, booksMark } from '../../agent-tools/booksMark';
import { validationError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import { NoteOnList, notesToLookAt } from '../../agent-tools/noteTotals';
import { answerNoteTotals } from '../../agent-tools/noteTotalsOwner';
import { RouteContext, Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approverAct } from './cashiers';

const owners =
  (run: (ctx: RouteContext) => Promise<NoteOnList[]>) =>
  async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'note-totals');
      const mark = booksMark(ctx.fyo);
      const notes = await run(ctx);
      ctx.res.setHeader(BOOKS_MARK_HEADER, mark);
      sendJson(ctx.res, 200, { success: true, notes });
    } catch (error) {
      const { status, payload } = refusalOf(error);
      sendJson(ctx.res, status, payload);
    }
  };

export function register(router: Router) {
  router.get(
    '/api/note-totals',
    owners((ctx) =>
      serialized(() => notesToLookAt(ctx.fyo, { answered: true }))
    )
  );
  router.post(
    '/api/note-totals/answer',
    owners((ctx) => {
      const body = (ctx.body ?? {}) as Record<string, unknown>;
      const by = approverAct(body);
      if (by.approverKind !== 'human')
        throw validationError([
          { field: 'approverKind', message: 'human: only the owner says this' },
        ]);
      return serialized(() => answerNoteTotals(ctx.fyo, body, by));
    })
  );
}
