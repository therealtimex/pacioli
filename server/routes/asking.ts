/**
 * Issue 310: whom the agent may ask about a transaction, and when. The owner's
 * only, as a Human (agent-tools/asking/acts.ts has the rules). Pacioli sends
 * nothing itself.
 *
 *   GET  /api/asking               the people with their addresses, the limits,
 *                                  and why questions are stopped, if they are
 *   GET  /api/asking/switch        only that, for the owner's menu, and how
 *                                  many messages nobody has settled and how
 *                                  many answers wait for the owner
 *   GET  /api/asking/entered/:id   a person entered, as shown before approving
 *   POST /api/asking/enter         { person, party | accounts: [{ account,
 *                                    end? }], channel, address, language,
 *                                    replaces? }: allows nothing yet
 *   POST /api/asking/approve       { contact, mark }
 *   POST /api/asking/remove        { contact }
 *   POST /api/asking/limits        { limits }
 *   POST /api/asking/start         { limits }: questions on, under these
 *   POST /api/asking/stop          at once
 *   POST /api/asking/go-on         { people: [id] }, after an older file
 *   POST /api/asking/settle        { number, outcome: sent | failed }: the
 *                                  owner has looked in the channel
 *   POST /api/asking/answer        { number, act: tie | putAside | onlyMe |
 *                                    everyone | read, message? }
 *   POST /api/asking/remove-answer { number }: its text and files, once it is
 *                                  put aside
 *   POST /api/asking/no-reminder   { number }: no second message about it
 *
 * Every POST has { approverId, reason } too. All but `enter` are recorded in
 * the approver log, never with a whole address.
 */
import type { Fyo } from 'fyo';
import { authorizeOwner } from '../../agent-tools/approverHttp';
import {
  approvePerson,
  enteredPerson,
  enterPerson,
  goOnAsking,
  OwnerAct,
  removePerson,
  setLimits,
  stopAsking,
} from '../../agent-tools/asking/acts';
import { answersShown, waits } from '../../agent-tools/asking/besideView';
import { ownerSettles } from '../../agent-tools/asking/giving';
import {
  ownerAnswers,
  ownerDoesntRemind,
  removeAnswerText,
} from '../../agent-tools/asking/ownerAnswers';
import { askingView, unsettled } from '../../agent-tools/asking/state';
import { serialized } from '../../agent-tools/invoke';
import { RouteContext, Router, sendJson } from '../http';
import { refusalOf } from '../passkeyGuard';
import { approverAct } from './cashiers';

type Body = Record<string, unknown>;
const bodyOf = (ctx: RouteContext): Body => (ctx.body ?? {}) as Body;

// `serialized`: two acts of one company never run side by side. The acts'
// transaction and the note written at its end rely on that.
const owners =
  (run: (ctx: RouteContext) => Promise<object>) =>
  async (ctx: RouteContext) => {
    try {
      authorizeOwner(ctx.req.headers, 'asking');
      const answer = await serialized(() => run(ctx));
      sendJson(ctx.res, 200, { success: true, ...answer });
    } catch (error) {
      const { status, payload } = refusalOf(error);
      sendJson(ctx.res, status, payload);
    }
  };

type Act = (fyo: Fyo, body: Body, who: OwnerAct) => Promise<object>;
const ACTS: Record<string, Act> = {
  enter: enterPerson,
  approve: approvePerson,
  remove: removePerson,
  limits: (fyo, body, who) => setLimits(fyo, body, who),
  start: (fyo, body, who) => setLimits(fyo, body, who, true),
  stop: (fyo, _, who) => stopAsking(fyo, who),
  'go-on': goOnAsking,
  settle: ownerSettles,
  answer: ownerAnswers,
  'remove-answer': removeAnswerText,
  'no-reminder': ownerDoesntRemind,
};

export function register(router: Router) {
  router.get(
    '/api/asking',
    owners(async ({ fyo }) => ({
      ...(await askingView(fyo)),
      answers: await answersShown(fyo),
    }))
  );
  router.get(
    '/api/asking/switch',
    owners(async (ctx) => {
      const { stopped, messages } = await askingView(ctx.fyo);
      return {
        stopped,
        unsettled: messages.filter(unsettled).length,
        answers: (await answersShown(ctx.fyo)).filter(waits).length,
      };
    })
  );
  router.get(
    '/api/asking/entered/:id',
    owners((ctx) => enteredPerson(ctx.fyo, ctx.params.id))
  );
  for (const [name, act] of Object.entries(ACTS))
    router.post(
      `/api/asking/${name}`,
      owners((ctx) => {
        const body = bodyOf(ctx);
        return act(ctx.fyo, body, approverAct(body));
      })
    );
}
