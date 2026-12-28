/**
 * Issue 284: whether the figures of a page that is open may be old. Each view
 * gives the mark that its figures were read at (agent-tools/booksMark.ts); a
 * page asks now and then whether that is still the one.
 *
 *   GET /api/books-mark   { mark }, for whoever reads views: the owner, a
 *                         named approver, a viewer
 *
 * It says nothing of what changed. It isn't under /api/view, whose reads are
 * recorded, and waits for no act: nobody did anything by asking.
 */
import { authorizeCredential } from '../../agent-tools/approverHttp';
import { booksMark } from '../../agent-tools/booksMark';
import { Router } from '../http';
import { answer, fyoOf } from './credentials';

export function register(router: Router) {
  router.get(
    '/api/books-mark',
    answer(async (ctx) => {
      authorizeCredential(ctx.req.headers);
      return { body: { mark: booksMark(await fyoOf()) } };
    }),
    { concurrent: true }
  );
}
