/**
 * Issue 361: whether another program changed documents, ledger or stock rows
 * in the company file. The owner's only (agent-tools/booksCheck.ts and
 * ledgerRecordActs.ts have the rules); the agent has get_books_check.
 *
 *   GET  /api/books-check         what holds, and what was found
 *   POST /api/books-check/run     compares now; answers before it ended
 *   POST /api/books-check/on      { seen }: from now on; asked if one is open
 *   POST /api/books-check/documents  adds them to a record without them
 *   POST /api/books-check/off     what is open then stays open
 *   POST /api/books-check/again   { seen }: accepts what was found
 *   POST /api/books-check/accept  { seen }: that the file isn't the one that
 *                                 Pacioli wrote last; in every state
 *
 * The last five have { approverId, approverKind?, reason } too, and are in
 * the company's approver log.
 */
import { authorizeOwner } from '../../agent-tools/approverHttp';
import {
  booksCheckForOwner,
  runBooksCheck,
} from '../../agent-tools/booksCheck';
import type { CopyAct } from '../../agent-tools/companyCopy';
import { validationError } from '../../agent-tools/errors';
import { serialized } from '../../agent-tools/invoke';
import {
  acceptLedgerEnd,
  recordDocumentsToo,
  startLedgerRecordAgain,
  turnLedgerRecordOff,
  turnLedgerRecordOn,
} from '../../agent-tools/ledgerRecordActs';
import type { BooksCheckPage } from '../../agent-tools/viewTypes';
import { RouteContext, Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approverAct } from './cashiers';
import type { Fyo } from 'fyo';

type Body = Record<string, unknown>;
type Act = (fyo: Fyo, by: CopyAct, body: Body) => Promise<BooksCheckPage>;
const ACTS: Record<string, Act> = {
  on: (fyo, by, body) => turnLedgerRecordOn(fyo, body.seen, by),
  documents: (fyo, by) => recordDocumentsToo(fyo, by),
  off: (fyo, by) => turnLedgerRecordOff(fyo, by),
  again: (fyo, by, body) => startLedgerRecordAgain(fyo, body.seen, by),
  accept: (fyo, by, body) => acceptLedgerEnd(fyo, body.seen, by),
};

/** The owner's own answer or refusal, in the shape of the approver's routes. */
const owners =
  (run: (ctx: RouteContext) => Promise<BooksCheckPage>) =>
  async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'books-check');
      const booksCheck = await run(ctx);
      sendJson(ctx.res, 200, { success: true, booksCheck });
    } catch (error) {
      const { status, payload } = refusalOf(error);
      sendJson(ctx.res, status, payload);
    }
  };

export function register(router: Router) {
  router.get(
    '/api/books-check',
    owners((ctx) => booksCheckForOwner(ctx.fyo))
  );
  router.post(
    '/api/books-check/run',
    owners((ctx) => {
      // Not awaited: it ends in the write queue, which this request has.
      void runBooksCheck(ctx.fyo);
      return booksCheckForOwner(ctx.fyo);
    })
  );
  for (const [name, act] of Object.entries(ACTS))
    router.post(
      `/api/books-check/${name}`,
      owners((ctx) => {
        const body = (ctx.body ?? {}) as Body;
        const by = approverAct(body);
        // The owner alone, never whoever decides approvals for them.
        if (by.approverKind !== 'human')
          throw validationError([
            {
              field: 'approverKind',
              message: 'human: only the owner does this',
            },
          ]);
        return serialized(() => act(ctx.fyo, by, body));
      })
    );
}
