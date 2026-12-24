/**
 * Issue 359, part 2: which approval rules apply to a document, and who may
 * approve it under them. The same judgement serves asking, deciding and the
 * posting gate.
 *
 * - Every rule that covers the document's kind, and whose amount it exceeds,
 *   applies, and **one person has to be in the list of each of them**.
 * - The owner meets only rules that name the owner. A Delegate meets none.
 * - What is counted (`countedOf`): an invoice's grand total; a payment's
 *   amount, its write-off included; an order's total; for the rest the debit
 *   rows of what it posts, which can't be made smaller by netting. All in
 *   the company's currency, as positive numbers. A cancel counts the same of
 *   the posted document. **What can't be counted is above every limit.**
 * - It is read from the approval's content, which is what gets signed, and
 *   from the posting that is signed with it. At posting both are what is
 *   about to be written.
 *
 * A company without rules has no judgement (null), and nothing is read for
 * it but that there are none.
 */
import type { Fyo } from 'fyo';
import { hasApprovalRules } from 'models/posting/approvalRulesNamed';
import { getPostingGate } from 'models/posting/gate';
import { ModelNameEnum } from 'models/types';
import { WHATIF_GATE_ID } from 'models/whatif/trace';
import type { ApprovalRule, RuleKind } from './approvalRuleShape';
import { OWNER } from './approvalRuleShape';
import type { NamedPerson, RulesState } from './approvalRules';
import { approvalRules, namedPeople, unverifiedRules } from './approvalRules';
import type { ApprovalAction, ApproverKind } from './approvals';
import { documentContentOf } from './approvals';
import { formatUnits, parseUnits, ZERO } from './decimal';
import { AgentToolError } from './errors';
import type { PostingLine } from './postingPreview';
import { ownerApproverName } from './selfApproval';
import type { Counted, PersonRef, RuleApplied, RulesView } from './viewTypes';

/** The rules in force, read once for all the documents of one request. */
export interface RulesInForce {
  rules: Extract<RulesState, { state: 'inForce' }>;
  people: NamedPerson[];
  ownerName: string | null;
}

/** A document as it is asked for, decided or posted. */
export interface Judged {
  schemaName: string;
  name: string;
  action: ApprovalAction;
  /** Its approval content (`approvalContent`). */
  content: Record<string, unknown>;
  /** What it posts; read only if a rule's amount needs it. */
  posting: () => Promise<PostingLine[]> | PostingLine[];
}

export interface Judgement {
  of: Pick<Judged, 'schemaName' | 'name'>;
  /** Null when no rule covers the document. */
  counted: Counted | null;
  applies: RuleApplied[];
  whoCanApprove: PersonRef[];
  signInsChanged: PersonRef[];
}

/** Null in a company without rules; throws when they can't be trusted. */
export async function rulesInForce(fyo: Fyo): Promise<RulesInForce | null> {
  const state = await approvalRules(fyo);
  if (state.state === 'none') return null;
  if (state.state === 'unverified') throw unverifiedRules(state);
  return {
    rules: state,
    people: await namedPeople(fyo, state.people),
    ownerName: await ownerApproverName(fyo),
  };
}

const INVOICES: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

const typeOf = (paymentType: unknown) => String(paymentType).toLowerCase();
const covers = (k: RuleKind, d: Judged, paymentType: unknown) =>
  k.action === d.action &&
  (k.schemaName === d.schemaName ||
    // `any` is of what posts: never a budget's or an order's confirm.
    (k.schemaName === 'any' && d.action !== 'confirm')) &&
  (!k.paymentType ||
    // Neither in nor out: covered by both.
    !['pay', 'receive'].includes(typeOf(paymentType)) ||
    k.paymentType === typeOf(paymentType));

/** Money as in the content, without its sign. */
const positive = (v: unknown) => {
  const units = typeof v === 'string' ? parseUnits(v) : null;
  return units === null ? null : formatUnits(units < ZERO ? -units : units);
};

const debitsOf = (rows: { debit: unknown }[]) => {
  let sum = ZERO;
  for (const { debit } of rows) {
    const units = parseUnits(debit ?? '0');
    if (units === null) return null;
    sum += units;
  }
  return formatUnits(sum);
};

/** The debit rows a posted document wrote. */
async function postedDebits(fyo: Fyo, d: Judged): Promise<string | null> {
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
    fields: ['debit', 'reverts'],
    filters: { referenceType: d.schemaName, referenceName: d.name },
  })) as { debit: unknown; reverts: unknown }[];
  return debitsOf(rows.filter((r) => !r.reverts));
}

async function countedOf(fyo: Fyo, d: Judged): Promise<Counted> {
  const content = documentContentOf(d.content);
  if (d.action === 'confirm')
    return { what: 'orderTotal', amount: positive(content.companyTotal) };
  if (INVOICES.includes(d.schemaName))
    return { what: 'total', amount: positive(content.baseGrandTotal) };
  if (d.schemaName === ModelNameEnum.Payment)
    return { what: 'payment', amount: positive(content.amount) };
  return {
    what: 'debits',
    amount:
      d.action === 'cancel'
        ? await postedDebits(fyo, d)
        : debitsOf(await d.posting()),
  };
}

const exceeds = (counted: Counted, above: string | null) => {
  if (above === null || counted.amount === null) return true;
  const amount = parseUnits(counted.amount);
  const limit = parseUnits(above);
  return amount === null || limit === null || amount > limit;
};

/** The rules that apply to `d`, and who can approve it. */
export async function judge(
  fyo: Fyo,
  inForce: RulesInForce,
  d: Judged
): Promise<Judgement> {
  const { paymentType } = documentContentOf(d.content);
  const covering = inForce.rules.rules.filter((r) =>
    r.kinds.some((k) => covers(k, d, paymentType))
  );
  const counted = covering.length ? await countedOf(fyo, d) : null;
  const applying: ApprovalRule[] = covering.filter((r) =>
    exceeds(counted!, r.above)
  );
  const people = [
    { id: OWNER, name: inForce.ownerName },
    ...inForce.people.filter((p) => p.signIn === 'same'),
  ];
  return {
    of: { schemaName: d.schemaName, name: d.name },
    counted,
    applies: applying.map(({ id, above, approvers }) => ({
      rule: id,
      above,
      approvers,
    })),
    whoCanApprove: people
      .filter(({ id }) => applying.every((r) => r.approvers.includes(id)))
      .map(({ id, name }) => ({ id, name })),
    signInsChanged: inForce.people
      .filter((p) => p.signIn === 'changed')
      .filter((p) => applying.some((r) => r.approvers.includes(p.id)))
      .map(({ id, name }) => ({ id, name })),
  };
}

interface Decider {
  approverKind: ApproverKind | null;
  /** Null for the owner's key. */
  approverCredential: string | null;
}

/** Whether this decider may approve, or did, under the rules that apply. */
const meets = (j: Judgement, by: Decider) =>
  !j.applies.length ||
  (by.approverKind === 'human' &&
    j.applies.every((r) =>
      r.approvers.includes(by.approverCredential ?? OWNER)
    ));

/** "the owner", "Lan" or "Lan or Minh". */
const peopleWords = (people: PersonRef[]) =>
  people
    .map((p) => (p.id === OWNER ? 'the owner' : p.name ?? p.id))
    .join(' or ');
const rulesWords = (js: Judgement[]) => {
  const rules = [...new Set(js.flatMap((j) => j.applies.map((r) => r.rule)))];
  return `approval rule${rules.length > 1 ? 's' : ''} ${rules.join(' and ')}`;
};
const countedWords = (fyo: Fyo, j: Judgement) =>
  !j.counted || j.applies.every((r) => r.above === null)
    ? ''
    : j.counted.amount === null
    ? ' (its amount could not be read, so it counts as above the limit)'
    : ` (counted: ${fyo.format(fyo.pesa(j.counted.amount), 'Currency')}${
        j.counted.what === 'debits' ? ', its debits' : ''
      })`;
const labelOf = (j: Judgement) => `${j.of.schemaName} ${j.of.name}`;

/** Who can approve all of these. */
const whoCanApproveAll = (js: Judgement[]) =>
  (js[0]?.whoCanApprove ?? []).filter((p) =>
    js.every((j) => j.whoCanApprove.some((q) => q.id === p.id))
  );

const detailsOf = (j: Judgement) => ({
  rulesApply: j.applies,
  ...(j.counted ? { counted: j.counted } : {}),
  whoCanApprove: j.whoCanApprove,
  ...(j.signInsChanged.length ? { signInsChanged: j.signInsChanged } : {}),
});

/** Asking: refused at once when nobody could approve it. */
export function assertSomebodyCanApprove(
  fyo: Fyo,
  js: Judgement[],
  field: 'name' | 'documents',
  till = false
) {
  const none = js.find((j) => !j.whoCanApprove.length);
  if (!none && (!js.length || whoCanApproveAll(js).length)) return;
  const judged = js.filter((j) => j.applies.length);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    none
      ? `${field}: nobody can approve ${labelOf(none)}${countedWords(
          fyo,
          none
        )} under ${rulesWords([
          none,
        ])}: no person who can sign in now is in every list. Tell the owner, who has to change the rules. No approval was requested.`
      : `${field}: no one person can approve all of these documents under ${rulesWords(
          judged
        )}. ${
          till
            ? "A till session's documents are approved together, so tell the owner, who has to change the rules so that one person can approve all of them. Who can approve which"
            : 'Ask for them in separate batches, by who can approve them'
        }: ${judged
          .slice(0, 5)
          .map((j) => `${labelOf(j)}: ${peopleWords(j.whoCanApprove)}`)
          .join('; ')}${
          judged.length > 5 ? '; …' : ''
        }. No approval was requested.`,
    {
      field,
      reason: none ? 'NOBODY_CAN_APPROVE' : 'NOBODY_CAN_APPROVE_ALL',
      ...(none
        ? { ...none.of, ...detailsOf(none) }
        : {
            documents: judged
              .slice(0, 20)
              .map((j) => ({ ...j.of, ...detailsOf(j) })),
          }),
    }
  );
}

/**
 * Deciding: whoever the rules know by name is held to the sign-in they know,
 * for every document, and for a rejection too.
 */
export function assertSignInKnown(inForce: RulesInForce, credential: string) {
  const p = inForce.people.find((x) => x.id === credential);
  if (!p || p.signIn === 'same') return;
  throw new AgentToolError(
    'FORBIDDEN',
    p.signIn === 'revoked'
      ? `${p.name}'s sign-in was revoked. Nothing was decided.`
      : `This isn't the sign-in that the approval rules know as ${p.name}'s: it was changed outside Pacioli. Nothing was decided. Tell the owner, who revokes it and makes a new one.`,
    {
      field: 'approverId',
      reason: p.signIn === 'revoked' ? 'SIGN_IN_REVOKED' : 'SIGN_IN_CHANGED',
    }
  );
}

/** Approving: refused when the rules ask for somebody else. */
export function assertMeetsRules(
  fyo: Fyo,
  js: Judgement[],
  by: Decider,
  batch: string | null = null
) {
  const not = js.filter((j) => !meets(j, by));
  if (!not.length) return;
  const [first] = not;
  const who = peopleWords(batch ? whoCanApproveAll(js) : first.whoCanApprove);
  throw new AgentToolError(
    'RULE_NOT_MET',
    `${
      batch
        ? `Approval batch ${batch}: under ${rulesWords(not)}, ${
            not.length
          } of its ${js.length} documents, such as `
        : `Under ${rulesWords(not)}, `
    }${labelOf(first)}${countedWords(fyo, first)}${batch ? ',' : ''} ${
      who
        ? `can only be approved by ${who}`
        : 'can be approved by nobody who can sign in now: the owner has to change the rules'
    }. Nothing was approved; you can still reject it.`,
    {
      field: 'id',
      ...detailsOf(first),
      ...(batch
        ? {
            whoCanApprove: whoCanApproveAll(js),
            documents: not
              .slice(0, 20)
              .map((j) => ({ ...j.of, ...detailsOf(j) })),
          }
        : {}),
    }
  );
}

/** A decision as it is signed. */
export interface Decided extends Decider {
  id: string;
  decidedAt: string | null;
  rulesVersion: number | null;
  rulesHash: string | null;
}

/**
 * Posting: why this decision, which verifies, doesn't meet the rules in
 * force; null when it does.
 * - A decision names the rules it was made under. Only those in force and
 *   the versions before them count: not what a confirmation put aside.
 * - One from before there were rules names none, and posts only what no rule
 *   covers.
 * - Whoever was revoked before the decision never decided. A sign-in that was
 *   changed since is no reason: the decision verifies, so it was made while
 *   the sign-in was theirs, and `assertSignInKnown` lets no new one through.
 */
export function decisionRefused(
  fyo: Fyo,
  { rules, people }: RulesInForce,
  j: Judgement,
  by: Decided
): AgentToolError | null {
  const no = (reason: string, why: string) =>
    new AgentToolError(
      'APPROVAL_RULES_NOT_MET',
      `${labelOf(j)}${countedWords(fyo, j)} is approved (${
        by.id
      }), but ${why}. Request a new approval.`,
      { field: 'name', approvalId: by.id, reason, ...detailsOf(j) }
    );
  const names = Boolean(by.rulesVersion || by.rulesHash);
  if (
    names &&
    !rules.chain.some(
      (v) => v.version === by.rulesVersion && v.hash === by.rulesHash
    )
  )
    return no(
      'PUT_ASIDE',
      'under approval rules that the owner put aside when confirming which ones apply'
    );
  const person = people.find((p) => p.id === by.approverCredential);
  if (
    person?.revokedAt &&
    !(Date.parse(by.decidedAt ?? '') < Date.parse(person.revokedAt))
  )
    return no(
      'SIGN_IN_REVOKED',
      `with ${person.name}'s sign-in after it was revoked`
    );
  if (!j.applies.length) return null;
  const who = peopleWords(j.whoCanApprove) || 'nobody at the moment';
  if (!names)
    return no(
      'BEFORE_RULES',
      `before there were approval rules, and ${rulesWords([
        j,
      ])} now asks for a decision by ${who}`
    );
  if (!meets(j, by))
    return no('NOT_MET', `not by somebody ${rulesWords([j])} asks for: ${who}`);
  return null;
}

/** The rules for `get_company_context`; null in a company without any. */
export async function rulesBrief(fyo: Fyo) {
  // Nothing is approved in a what-if copy, and it has no approver key.
  if (getPostingGate(fyo)?.id === WHATIF_GATE_ID)
    return (await hasApprovalRules(fyo))
      ? {
          state: 'notJudged' as const,
          why: 'Approval rules are not judged in a what-if copy.',
        }
      : null;
  let inForce: RulesInForce | null;
  try {
    inForce = await rulesInForce(fyo);
  } catch (error) {
    if (!(error instanceof AgentToolError)) throw error;
    return { state: 'unverified' as const, why: error.message };
  }
  if (!inForce) return null;
  const { rules, people, ownerName } = inForce;
  const nameOf = (id: string) =>
    id === OWNER ? ownerName : people.find((p) => p.id === id)?.name ?? null;
  return {
    state: 'inForce' as const,
    version: rules.version,
    rules: rules.rules.map(({ id, kinds, above, approvers }) => ({
      rule: id,
      kinds,
      above,
      approvers: approvers.map((a) => ({ id: a, name: nameOf(a) })),
    })),
  };
}

/** For the answers to asking and reading; empty when no rule applies. */
export async function rulesView(
  fyo: Fyo,
  documents: Judged[],
  decided: Decided | null = null
): Promise<RulesView> {
  let inForce: RulesInForce | null;
  try {
    inForce = await rulesInForce(fyo);
  } catch (error) {
    if (!(error instanceof AgentToolError)) throw error;
    return { rulesUnverified: error.message };
  }
  if (!inForce) return {};
  const js: Judgement[] = [];
  for (const d of documents) js.push(await judge(fyo, inForce, d));
  const refused =
    decided &&
    js.map((j) => decisionRefused(fyo, inForce!, j, decided)).find(Boolean);
  const applying = js.filter((j) => j.applies.length);
  const once = <T>(all: T[], key: (v: T) => string) => [
    ...new Map(all.map((v) => [key(v), v])).values(),
  ];
  const changed = once(
    applying.flatMap((j) => j.signInsChanged),
    (p) => p.id
  );
  return {
    ...(applying.length
      ? {
          rulesApply: once(
            applying.flatMap((j) => j.applies),
            (r) => r.rule
          ),
          // One document's; in a batch each has its own.
          ...(documents.length === 1 && applying[0].counted
            ? { counted: applying[0].counted }
            : {}),
          whoCanApprove: whoCanApproveAll(js),
        }
      : {}),
    ...(changed.length ? { signInsChanged: changed } : {}),
    ...(refused ? { rulesNotMet: refused.message } : {}),
  };
}
