/**
 * Issue 360, part 6: the steps on a person's own device. Only the approval
 * listener has these routes (server/passkeyListener.ts), which has checked
 * the way in and the sign-in before they run.
 *
 * Who signs, for which company and at which address is read here from the
 * sign-in and the company file, never from what the page says.
 */
import type { Fyo } from 'fyo';
import { approvalAddress } from '../../agent-tools/approvalAddress';
import {
  ApproverWho,
  authorizeApproverWho,
  credentialOf,
  deviceOf,
} from '../../agent-tools/approverHttp';
import { enteredPerson } from '../../agent-tools/asking/acts';
import { companyCopy, passkeysInBooks } from '../../agent-tools/companyCopy';
import { currentCompanyId } from '../../agent-tools/companyContext';
import { deviceSees } from '../../agent-tools/deviceSees';
import { validationError } from '../../agent-tools/errors';
import { inOneTurn } from '../../agent-tools/invoke';
import {
  created,
  Here,
  letIn,
  signed,
  Start,
  startCeremony,
  Step,
  typedBack,
  waitingPasskeys,
} from '../../agent-tools/passkeyCeremonies';
import {
  Answer,
  changesWaiting,
  finishChange,
  startChange,
} from '../../agent-tools/passkeyChanges';
import { documentsOfApprovals } from '../../agent-tools/openApprovals';
import { putPasskeysBack } from '../../agent-tools/passkeyCopy';
import { readNotesShown } from '../../agent-tools/notesShown';
import {
  finishDecision,
  startDecision,
} from '../../agent-tools/passkeyDecisions';
import {
  finishMoneyLater,
  finishWithdrawal,
  startMoneyLater,
  startWithdrawal,
} from '../../agent-tools/passkeyWithdrawals';
import type { PasskeyRegistration } from '../../agent-tools/passkeyRegistration';
import { refused } from '../../agent-tools/passkeys';
import type { ChangeStatement } from '../../agent-tools/passkeyStatements';
import { passkeyState } from '../../agent-tools/passkeyState';
import type { DeviceState } from '../../agent-tools/passkeyViewTypes';
import { ownerApproverName } from '../../agent-tools/selfApproval';
import {
  laterView,
  withdrawnViewNow,
} from '../../agent-tools/withdrawnViews';
import type { Said, SaidLater } from '../../agent-tools/withdrawSaid';
import { readSaid, readSaidLater } from '../../agent-tools/withdrawSaid';
import { RouteContext, Router, sendJson } from '../http';
import { personShown } from '../people';
import { performer, refusalOf } from '../passkeyGuard';
import { waitAgainByPasskey } from '../userRows';

type Body = Record<string, unknown>;

/**
 * Issue 310: whom the agent may ask. What is signed has only the end of the
 * address and a mark, so the person reads the whole one, and an example of
 * what goes out, beside it. The mark says that it is the same.
 */
export async function withPerson<T extends object>(fyo: Fyo, answer: T) {
  const { statement } = answer as { statement?: ChangeStatement };
  // Issue 414: whose passphrase it is, by name too.
  const passphrase = /^POST \/api\/users\/([^/]+)\/passphrase$/.exec(
    statement?.route ?? ''
  );
  if (passphrase) {
    // 339177b3's V (U3.2b): what lapses with it, by its documents.
    const { lapses } = (statement?.new ?? {}) as { lapses?: unknown };
    return {
      ...answer,
      user: await personShown(fyo, passphrase[1]),
      documents: await documentsOfApprovals(
        fyo,
        Array.isArray(lapses) ? lapses.map(String) : []
      ),
    };
  }
  if (statement?.route !== 'POST /api/asking/approve') return answer;
  const { contact } = statement.new as { contact?: unknown };
  return { ...answer, person: await enteredPerson(fyo, String(contact)) };
}

/** A text of the body, never anything else. */
function text(body: Body, field: string, max = 200): string {
  const v = body[field];
  if (typeof v === 'string' && v.trim() && v.length <= max) return v;
  throw validationError([
    { field, message: `a text of 1 to ${max} characters` },
  ]);
}

/** What each step needs, by its kind; anything else of the body is dropped. */
const STARTS: { [K in Start['kind']]: (b: Body) => Start } = {
  first: (b) => ({ kind: 'first', deviceName: text(b, 'deviceName') }),
  add: (b) => ({ kind: 'add', deviceName: text(b, 'deviceName') }),
  recover: (b) => ({
    kind: 'recover',
    deviceName: text(b, 'deviceName'),
    typed: text(b, 'typed'),
  }),
  chain: (b) => ({
    kind: 'chain',
    deviceName: text(b, 'deviceName'),
    by: text(b, 'by'),
  }),
  code: (b) => ({ kind: 'code', by: text(b, 'by') }),
  revoke: (b) => ({
    kind: 'revoke',
    by: text(b, 'by'),
    revoked: text(b, 'revoked'),
  }),
  settle: (b) => ({
    kind: 'settle',
    by: text(b, 'by'),
    kept: text(b, 'kept'),
  }),
};
/** Issue 310: the answers their page showed; anything else counts as none. */
const answersShown = ({ answersShown: shown }: Body): number[] | null =>
  Array.isArray(shown) ? shown.filter((n) => Number.isInteger(n)) : null;

/** Task small75: the mark of the notes it showed; none: the page is old. */
const notesOf = ({ notesShown }: Body) => ({
  mark: readNotesShown(notesShown),
  page: true,
});

/** Issue 268: what they say of it, checked as the other route does. */
const saidOf = ({ reason, money, then, documents }: Body): Said =>
  readSaid({ reason, money, then, documents });
const saidLaterOf = (b: Body): SaidLater => {
  const { withdrawal, document, money, on, payments } = b;
  return readSaidLater({ withdrawal, document, money, on, payments });
};

function startOf(body: Body): Start {
  const kind = text(body, 'kind');
  if (!Object.prototype.hasOwnProperty.call(STARTS, kind))
    throw validationError([
      { field: 'kind', message: `one of ${Object.keys(STARTS).join(', ')}` },
    ]);
  return STARTS[kind as Start['kind']](body);
}

interface Asked {
  here: Here;
  who: ApproverWho;
  body: Body;
  params: Record<string, string>;
}

async function hereOf(ctx: RouteContext): Promise<Omit<Asked, 'body'>> {
  const { fyo } = ctx;
  const { who } = authorizeApproverWho(ctx.req.headers, 'device');
  const { origin, rpId } = await approvalAddress(fyo);
  if (!origin || !rpId)
    throw refused('No address is set for the approval pages.', 'NO_ADDRESS');
  const [name] = await fyo.db.getSingleValues({
    fieldname: 'companyName',
    parent: 'AccountingSettings',
  });
  return {
    who,
    params: ctx.params,
    here: {
      fyo,
      company: { id: currentCompanyId(), name: String(name?.value ?? '') },
      origin,
      rpId,
      browser: deviceOf(who),
      who: {
        approverCredential: credentialOf(who),
        approverId:
          who.kind === 'owner'
            ? (await ownerApproverName(fyo)) ?? 'Owner'
            : who.fullName,
      },
    },
  };
}

/** The passkeys as the page shows them after the last step. */
const shown = async ({ here }: Asked, step: Step) => ({
  success: true,
  ...(step.next === 'done'
    ? { ceremony: step.ceremony, next: step.next, state: await stateOf(here) }
    : step),
});
/** Issue 414 U3.2b: each passkey with whom it confirmed (by credential id). */
export const withConfirms = <P extends { credentialId: string }>(
  passkeys: P[],
  waitAgain: Map<string, { fullName: string; approvals: string[] }[]>
): P[] =>
  passkeys.map((p) =>
    waitAgain.has(p.credentialId)
      ? { ...p, confirms: waitAgain.get(p.credentialId)! }
      : p
  );
const stateOf = async (here: Here): Promise<DeviceState> => {
  const isOwner = here.who.approverCredential === 'owner';
  const state = await passkeyState(here.fyo);
  // Issue 414 U3.2b: whom a revoke makes wait again, named before it.
  const waitAgain = isOwner
    ? await waitAgainByPasskey(here.fyo)
    : new Map<string, never>();
  return {
    company: here.company,
    who: here.who,
    ...state,
    passkeys: withConfirms(state.passkeys, waitAgain),
    sees: await deviceSees(here.fyo),
    passkeysInBooks: passkeysInBooks(await companyCopy(here.fyo)),
    // Only the owner lets one in.
    waiting: isOwner ? waitingPasskeys(here) : [],
    changes: await changesWaiting(here.fyo, here.who.approverCredential),
  };
};
const plain = (asked: object | Answer): Answer =>
  'answer' in asked
    ? (asked as { answer: Answer }).answer
    : { status: 200, payload: { success: true, ...asked } };

/** Each step, by its route. */
function steps(
  main: Router
): [string, string, (a: Asked) => Promise<Answer>][] {
  const step = (run: (a: Asked) => Promise<Step>) => async (a: Asked) => ({
    status: 200,
    payload: await shown(a, await run(a)),
  });
  const perform = performer(main);
  return [
    ['GET', '/api/device', async (a) => plain(await stateOf(a.here))],
    [
      'POST',
      '/api/device/ceremonies',
      step((a) => startCeremony(a.here, startOf(a.body))),
    ],
    [
      'POST',
      '/api/device/ceremonies/:id/typed',
      step((a) => typedBack(a.here, a.params.id, text(a.body, 'typed'))),
    ],
    [
      'POST',
      '/api/device/ceremonies/:id/created',
      step((a) =>
        created(a.here, a.params.id, {
          credentialId: text(a.body, 'credentialId', 2000),
          authenticatorData: text(a.body, 'authenticatorData', 20_000),
          clientDataJSON: text(a.body, 'clientDataJSON', 20_000),
        } as PasskeyRegistration)
      ),
    ],
    [
      'POST',
      '/api/device/ceremonies/:id/let-in',
      step((a) => letIn(a.here, a.params.id, text(a.body, 'by'))),
    ],
    [
      'POST',
      '/api/device/ceremonies/:id/signed',
      step((a) => signed(a.here, a.params.id, a.body)),
    ],
    [
      'POST',
      '/api/device/approvals/:id/start',
      async ({ here, params, body }) =>
        plain(
          await startDecision(here, {
            id: params.id,
            by: text(body, 'by'),
            reason: text(body, 'reason', 2000),
            notes: notesOf(body),
          })
        ),
    ],
    [
      'POST',
      '/api/device/approvals/signed/:ceremony',
      async ({ here, params, body }) => {
        const { id, status } = await finishDecision(
          here,
          params.ceremony,
          body,
          answersShown(body),
          notesOf(body)
        );
        return plain({ id, status });
      },
    ],
    [
      'POST',
      '/api/device/withdrawals/:id/start',
      async ({ here, params, body }) => {
        const by = text(body, 'by');
        const said = saidOf(body);
        return plain(await startWithdrawal(here, { id: params.id, by, said }));
      },
    ],
    [
      'POST',
      '/api/device/withdrawals/signed/:ceremony',
      async ({ here, params, body }) => {
        const { withdrawal } = await finishWithdrawal(
          here,
          params.ceremony,
          body
        );
        return plain({
          withdrawn: await withdrawnViewNow(here.fyo, withdrawal),
        });
      },
    ],
    [
      'POST',
      '/api/device/withdrawn-money/:id/start',
      async ({ here, params, body }) => {
        const by = text(body, 'by');
        const said = saidLaterOf(body);
        return plain(await startMoneyLater(here, { id: params.id, by, said }));
      },
    ],
    [
      'POST',
      '/api/device/withdrawn-money/signed/:ceremony',
      async ({ here, params, body }) =>
        plain({
          later: laterView(await finishMoneyLater(here, params.ceremony, body)),
        }),
    ],
    [
      'POST',
      '/api/device/changes/:id/start',
      async ({ here, who, params, body }) =>
        plain(
          await withPerson(
            here.fyo,
            await startChange(
              here,
              {
                id: params.id,
                by: text(body, 'by'),
                typed: body.typed,
              },
              who,
              perform
            )
          )
        ),
    ],
    [
      'POST',
      '/api/device/changes/signed/:ceremony',
      ({ here, who, params, body }) =>
        finishChange(here, params.ceremony, body, who, perform),
    ],
    [
      'POST',
      '/api/device/put-back',
      async (a) => {
        if (a.who.kind !== 'owner')
          throw refused('Only the owner puts passkeys back.', 'OWNER_ONLY');
        const { names } = await putPasskeysBack(a.here.fyo, {
          approverId: a.here.who.approverId,
          reason: text(a.body, 'reason', 2000),
        });
        return plain({ names, state: await stateOf(a.here) });
      },
    ],
  ];
}

/** The writes among them: their own signature is their guard. */
export const DEVICE_ROUTES: ReadonlySet<string> = new Set(
  steps(new Router())
    .filter(([method]) => method !== 'GET')
    .map(([method, pattern]) => `${method} ${pattern}`)
);

export function register(router: Router, main: Router) {
  for (const [method, pattern, run] of steps(main))
    router.route(method, pattern, async (ctx) => {
      let out: Answer;
      try {
        // One turn from reading who and where to the last write.
        out = await inOneTurn(async () => {
          const body =
            ctx.body && typeof ctx.body === 'object' ? (ctx.body as Body) : {};
          return run({ ...(await hereOf(ctx)), body });
        });
      } catch (error) {
        out = refusalOf(error);
      }
      sendJson(ctx.res, out.status, out.payload);
    });
}
