/**
 * Issue 360, part 5: once a company has passkeys, every write that the
 * owner's key, or a named approver's sign-in, opens waits for that person's
 * passkey (agent-tools/passkeyChanges.ts). Except those listed here, each with
 * why it loosens nothing.
 *
 * It fails closed: a route added later needs a passkey until it is listed,
 * and a test reads the router itself and names the ones that aren't.
 */
import { limitsOf, tightens } from '../agent-tools/asking/limits';
import { readSwitch } from '../agent-tools/asking/state';
import { ownerCanSign, passkeyMode } from '../agent-tools/approvalRules';
import { authorizeApproverWho } from '../agent-tools/approverHttp';
import {
  httpStatusFor,
  toAgentToolError,
  validationError,
} from '../agent-tools/errors';
import { inOneTurn, serialized } from '../agent-tools/invoke';
import { Answer, Perform, proposeChange } from '../agent-tools/passkeyChanges';
import { purchaseOrderApprovalAbove } from '../agent-tools/selfApproval';
import {
  approverSignIns,
  refuseApproverPassword,
} from '../agent-tools/signInUsers';
import { headersOfSigned } from '../agent-tools/signedRequest';
import { getPeriodLock } from '../models/closing/periodLock';
import { companyFyo } from './companies';
import { HttpError, RouteContext, Router, sendJson, WriteGuard } from './http';

type Body = Record<string, unknown>;
const bodyOf = (ctx: RouteContext): Body =>
  ctx.body && typeof ctx.body === 'object' ? (ctx.body as Body) : {};
const WHO = ['approverId', 'approverKind', 'reason'];
const membersOf = (ctx: RouteContext) =>
  Object.keys(bodyOf(ctx)).filter((k) => !WHO.includes(k));

/** Why a write needs no passkey, and, if not always, when it doesn't. */
export interface Alone {
  why: string;
  when?: (ctx: RouteContext) => Promise<boolean>;
  /** Refused at once with passkeys on, before anything waits for a device. */
  refuse?: (ctx: RouteContext) => Promise<void>;
}

const AGENT =
  'The agent’s key: it drafts, asks and reads, and posts only what was approved.';
const TILL = 'Drafts of a till; a person decides the session’s batch.';
const DRAFT = 'A draft, or its papers: posting needs an approval.';
const ANSWER =
  'An answer that no approval, posting or closing of a period goes by.';
const COMPANIES =
  'Another company, or none: its own rules and passkeys hold there.';

/** Written by the agent too, so the owner's key opens nothing by it. */
const PAYEE = 'payee1099';

/** `yes` for a member that only refuses more. */
const TIGHTENS: Record<
  string,
  (value: unknown, ctx: RouteContext) => Promise<boolean> | boolean
> = {
  requireSecondApprover: (v) => v === true,
  purchaseOrderApprovalAbove: async (v, ctx) => {
    if (typeof v !== 'string' && typeof v !== 'number') return false;
    const now = await purchaseOrderApprovalAbove(ctx.fyo);
    try {
      return now === null || !ctx.fyo.pesa(v).gt(ctx.fyo.pesa(now));
    } catch {
      return false;
    }
  },
};

export const OWNER_KEY_ALONE: Record<string, Alone> = {
  /* Decisions, asking and posting: the gate asks for what the rules ask. */
  'POST /api/approvals/:id/decide': {
    why: 'What a rule covers with a passkey can’t be approved this way (ruleJudgement.ts); rejecting only refuses.',
  },
  'POST /api/approvals/:id/post': { why: 'Posting meets the gate.' },
  'POST /api/approvals/request': { why: 'It only asks for an approval.' },
  'POST /api/approvals/changes/discard': {
    why: 'It only refuses: whoever still wants the change asks for it again.',
  },

  /* What only refuses more. */
  'POST /api/approvals/settings': {
    why: 'Only a second approver turned on, or a lower limit for purchase orders: both refuse more. And a 1099 payee: the agent’s own set_party_1099 writes the same.',
    when: async (ctx) => {
      const members = membersOf(ctx);
      if (members.includes(PAYEE)) {
        if (members.length === 1) return true;
        // It can hold a tax number, which no stored change may keep.
        throw validationError([
          {
            field: PAYEE,
            message: 'send it on its own, without other settings',
          },
        ]);
      }
      for (const m of members)
        if (!(await TIGHTENS[m]?.(bodyOf(ctx)[m], ctx))) return false;
      return members.length > 0;
    },
  },
  'POST /api/approvals/period-lock': {
    why: 'Only a later date: it closes more.',
    when: async (ctx) => {
      const { lockDate, booksSeen: _, ...rest } = bodyOf(ctx);
      if (typeof lockDate !== 'string') return false;
      if (Object.keys(rest).some((k) => !WHO.includes(k))) return false;
      const now = (await serialized(() => getPeriodLock(ctx.fyo))).lockDate;
      return /^\d{4}-\d\d-\d\d$/.test(lockDate) && (!now || lockDate >= now);
    },
  },
  'POST /api/approvals/credentials/:id/revoke': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/agent-access/always': {
    why: 'Only turned on: then agents always need their key.',
    when: (ctx) => Promise.resolve(bodyOf(ctx).always === true),
  },
  /* Issue 310: nobody may be asked by these. */
  'POST /api/asking/enter': {
    why: 'It keeps what was typed; the person may be asked only once approved.',
  },
  'POST /api/asking/remove': { why: 'One person fewer who may be asked.' },
  'POST /api/asking/stop': { why: 'It stops every question.' },
  'POST /api/asking/answer': {
    why: 'An answer approves nothing: tied to a message it only stands beside the approval, where the agent stops for it.',
  },
  'POST /api/asking/remove-answer': {
    why: 'Only one put aside, which stands beside no approval.',
  },
  'POST /api/asking/no-reminder': { why: 'One message fewer.' },
  'POST /api/asking/settle': {
    why: 'Only “it was sent”: its questions aren’t asked again. “It wasn’t sent” lets another message out.',
    when: (ctx) => Promise.resolve(bodyOf(ctx).outcome === 'sent'),
  },
  'POST /api/asking/limits': {
    why: 'Only limits that allow nothing the present ones don’t.',
    when: async (ctx) => {
      try {
        const to = limitsOf(bodyOf(ctx).limits);
        return tightens((await readSwitch(ctx.fyo)).limits, to);
      } catch {
        return false;
      }
    },
  },
  /* Issue 376: the mark only refuses more; `try` and taking it off don't. */
  'POST /api/company-copy/mark': { why: 'A marked file only refuses more.' },
  'POST /api/company-copy/keep': { why: 'It stays a copy.' },
  'POST /api/company-copy/new-keys': {
    why: 'It is refused in a company with passkeys (routes/companyCopy.ts).',
  },
  'POST /api/company-copy/change': {
    why: 'Read only refuses more; a name refuses nothing.',
    when: (ctx) => Promise.resolve(bodyOf(ctx).documents !== 'try'),
  },
  'POST /api/approvals/rules/preview': { why: 'Nothing of it is kept.' },
  'POST /api/approvals/rules/older-file': {
    why: 'Only where the file has no passkey of the owner’s that counts: there is none to ask for, and it opens nothing else.',
    when: (ctx) => serialized(async () => !(await ownerCanSign(ctx.fyo))),
  },

  /* Answers that nothing goes by. */
  'POST /api/approvals/control-finding-answer': { why: ANSWER },
  'POST /api/approvals/control-signoff': { why: ANSWER },
  'POST /api/approvals/household-owner-answer': { why: ANSWER },
  'POST /api/approvals/purchase-payment-answer': { why: ANSWER },
  'POST /api/approvals/fixed-asset-match': { why: ANSWER },
  'POST /api/approvals/recurring-period-answer': { why: ANSWER },
  'POST /api/note-totals/answer': { why: ANSWER },
  'POST /api/open-amounts/answer': { why: ANSWER },
  'POST /api/books-check/run': {
    why: 'It compares the rows with the record, and keeps what it found.',
  },
  'POST /api/approvals/old-books-again': {
    why: 'It compares a file that is there with the books, and keeps the result.',
  },
  'POST /api/agent-access/dismiss': {
    why: 'Refused calls put aside; recorded.',
  },

  /* Drafts and their papers. */
  'POST /api/ui/drafts/fund-transfer': { why: DRAFT },
  'POST /api/ui/drafts/journal-entry': { why: DRAFT },
  'POST /api/ui/drafts/journal-entry-links': { why: DRAFT },
  'POST /api/ui/drafts/purchase-invoice': { why: DRAFT },
  'POST /api/ui/drafts/restriction-release': { why: DRAFT },
  'POST /api/ui/drafts/sales-invoice': { why: DRAFT },
  'POST /api/ui/drafts/source-attach': { why: DRAFT },
  'POST /api/ui/drafts/source-detach': { why: DRAFT },
  'POST /api/ui/drafts/source-put-back': { why: DRAFT },
  'POST /api/ui/records/source-put-back': {
    why: 'Only the bytes whose SHA-256 the record has are taken.',
  },
  'POST /api/card-clearing/payout': { why: DRAFT },
  'POST /api/einvoices/:invoice/retry': {
    why: 'Sends again what was issued for a posted invoice.',
  },

  /* Reads that take their question in the body. */
  'POST /api/view/fct-return': { why: 'A read.' },
  'POST /api/view/pit-finalisation': { why: 'A read.' },
  'POST /api/view/pit-return': { why: 'A read.' },

  /* Issue 414. Making the owner's account isn't here: it waits. */
  'POST /api/sign-in': {
    why: 'It opens what the person may do, and nothing that waits for a passkey.',
  },
  'POST /api/owner-account/prepare': {
    why: 'A password made ready; the account is made by a request that waits.',
  },
  'POST /api/owner-account/confirm': { why: 'It changes nothing.' },
  'POST /api/owner-account/change-password': {
    why: 'It asks for the present password, and the new one opens the same.',
  },
  'POST /api/owner-account/browsers/end': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/owner-account/sign-out': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },

  /* Viewers and cashiers with a password. */
  'POST /api/users': {
    why: 'A cashier never decides. A viewer waits, as with a long key.',
    when: (ctx) => Promise.resolve(bodyOf(ctx).kind === 'cashier'),
    // Issue 414 (339177b3's S2-2): no approver gets a password with passkeys
    // on; said before the owner confirms a change that would then fail.
    refuse: async (ctx) => {
      if (bodyOf(ctx).kind === 'approver')
        await refuseApproverPassword(ctx.fyo, null);
    },
  },
  'POST /api/users/:id/passphrase': {
    why: 'A cashier never decides. A viewer waits, as with a long key.',
    when: (ctx) => Promise.resolve(/^CSH-/.test(ctx.params.id)),
    refuse: async (ctx) => {
      if ((await approverSignIns(ctx.fyo)).has(ctx.params.id))
        await refuseApproverPassword(ctx.fyo, null);
    },
  },
  'POST /api/users/:id/confirm': { why: 'It lets nobody in.' },
  // Issue 414 U3: with passkeys on an approver's password waits for the
  // owner's passkey behind the person (U3.2), whatever the tap said.
  'POST /api/users/:id/tap-yes': {
    why: 'With passkeys on, the approver waits for the owner’s passkey as well.',
  },
  'POST /api/users/:id/tap-no': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/users/:id/end-old-key': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/users/:id/remove': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/my-sign-in/change-password': {
    why: 'It asks for the present password, and the new one opens the same.',
  },
  'POST /api/my-sign-in/sign-out': {
    why: 'A sign-in that ends only refuses more, and never waits for a device.',
  },
  'POST /api/my-sign-in/waiting/sign-out': {
    why: 'A waiting browser ending itself only refuses more, and never waits for a device.',
  },

  /* The till. */
  'POST /api/till/cashiers': { why: 'A cashier never decides.' },
  'POST /api/till/cashiers/:id/revoke': { why: 'A cashier never decides.' },
  'POST /api/till/sessions': { why: TILL },
  'POST /api/till/sessions/:name/:what': { why: TILL },
  'POST /api/till/sessions/:name/sales/:invoice/discard': { why: TILL },

  /* Companies and the agent's key. */
  'POST /api/agent-token': { why: 'The agent’s key never approves.' },
  'POST /api/companies': { why: COMPANIES },
  'PATCH /api/companies/:id': {
    why: 'A name. What a passkey signs names the company by its id too.',
  },
  'POST /api/companies/:id/archive': { why: 'Takes a company out of use.' },
  'POST /api/companies/:id/unarchive': {
    why: 'Opens the file that is there, and its rules are checked as after a restore.',
  },
  'POST /api/companies/:id/approver-token': {
    why: 'A new key makes that company’s rules wait for its owner’s passkey.',
  },
  'POST /api/companies/:id/agent-token': {
    why: 'The agent’s key never approves.',
  },
  'POST /api/companies/:id/agent-token/replace': {
    why: 'The agent’s key never approves.',
  },
  'POST /api/companies/:id/workspace': { why: 'Which agents may ask.' },
  'POST /api/companies/:id/workspace/unbind': { why: 'Which agents may ask.' },
  'POST /api/setup/claim': { why: 'Before there is a company.' },
  'POST /api/setup/company': { why: 'Before there is a company.' },

  /* The agent's own surface: its key opens nothing of the owner's. */
  'POST /api/agent-tools/:tool': { why: AGENT },
  'POST /api/agent-tools/attach_source': { why: AGENT },
  'POST /api/agent-tools/create_draft_expense_claim': { why: AGENT },
  'POST /api/agent-tools/finance/budget-variance': { why: AGENT },
  'POST /api/agent-tools/finance/cash-bridge': { why: AGENT },
  'POST /api/agent-tools/finance/cash-forecast': { why: AGENT },
  'POST /api/agent-tools/finance/chase-list': { why: AGENT },
  'POST /api/agent-tools/finance/explain-change': { why: AGENT },
  'POST /api/agent-tools/finance/kpis': { why: AGENT },
  'POST /api/agent-tools/finance/payment-behaviour': { why: AGENT },
  'POST /api/agent-tools/finance/tax-calendar': { why: AGENT },
};

/** Runs a stored request by its own route, as the person who confirmed it. */
export const performer =
  (router: Router): Perform =>
  async (asked, as) => {
    const fyo = companyFyo();
    if (!fyo) throw new Error('No company file is open');
    return router.perform(asked, headersOfSigned(as), fyo);
  };

/** A refusal in the words and the shape of the approver's routes. */
export function refusalOf(error: unknown): Answer {
  // No company file is open: the server's own answer.
  if (error instanceof HttpError) throw error;
  const e = toAgentToolError(error);
  return {
    status: httpStatusFor(e.code),
    payload: {
      success: false,
      error: e.message,
      code: e.code,
      details: e.details ?? null,
    },
  };
}

export const passkeyGuard =
  (router: Router): WriteGuard =>
  async ({ method, pattern }, ctx, run) => {
    const alone = OWNER_KEY_ALONE[`${method} ${pattern}`];
    if (alone && !alone.when) return run();
    const judged = async () => {
      let answer: Answer | null;
      try {
        answer = await waitsFor(router, method, ctx, alone);
      } catch (error) {
        answer = refusalOf(error);
      }
      // The route's own answer, and its own words where it refuses.
      if (!answer) return run();
      sendJson(ctx.res, answer.status, answer.payload);
    };
    // Where it depends on what is there now, one turn from looking to writing:
    // of two that lower a limit, the second could raise it again. No other
    // route holds up the company's queue for longer than it did.
    return alone ? inOneTurn(judged) : judged();
  };

/** The answer in the route's place, or null: the route runs as always. */
async function waitsFor(
  router: Router,
  method: string,
  ctx: RouteContext,
  alone?: Alone
): Promise<Answer | null> {
  const { fyo } = ctx;
  if (!(await serialized(() => passkeyMode(fyo)))) return null;
  // Whoever may not make it is told so by the route, as always.
  const { who } = authorizeApproverWho(ctx.req.headers, ctx.path);
  if (await alone?.when?.(ctx)) return null;
  if (alone?.refuse) await serialized(() => alone.refuse!(ctx));
  const proposed = await proposeChange(
    fyo,
    { method, path: ctx.path, body: bodyOf(ctx) },
    who,
    performer(router)
  );
  return 'answer' in proposed
    ? proposed.answer
    : { status: 202, payload: { success: true, ...proposed } };
}
