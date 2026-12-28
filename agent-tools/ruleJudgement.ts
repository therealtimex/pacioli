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
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { hasApprovalRules } from 'models/posting/approvalRulesNamed';
import { getPostingGate } from 'models/posting/gate';
import { WHATIF_GATE_ID } from 'models/whatif/trace';
import { passkeyRequired } from './approvalPages';
import type { ApprovalRule } from './approvalRuleShape';
import { OWNER } from './approvalRuleShape';
import type { NamedPerson, PreviewPass, RulesState } from './approvalRules';
import {
  approvalRules,
  approvedWithoutRules,
  namedPeople,
  passkeyMode,
  unverifiedRules,
} from './approvalRules';
import type { ApprovalAction, ApproverKind } from './approvals';
import { documentContentOf } from './approvals';
import { parseUnits } from './decimal';
import { AgentToolError } from './errors';
import { waitsForTapNow } from './signInEnd';
import {
  DecisionToCheck,
  NoPasskey,
  PasskeyOfDecision,
  passkeyOfDecision,
  WhatWasApproved,
} from './passkeyDecision';
import { readPasskeysAgain } from './passkeys';
import { PostingLine, postingHashOf } from './postingPreview';
import type { Judged } from './ruleCounted';
import {
  countedOf,
  countedUnder,
  covers,
  largestCounted,
  movesMoney,
  wayOf,
} from './ruleCounted';
import {
  BooksRates,
  countedAtBooks,
  foreignOnly,
  movedAtBooks,
} from './ruleForeign';
import {
  bankAccounts,
  kindCovers,
  moneyContext,
  movedOf,
  paymentWay,
} from './ruleMoney';
import { RATES_NEED } from './needVersion';
import { countMoneyOnce, MONEY_NEED } from './ruleMoneyOnce';
import { countRatesOnce } from './ruleRatesOnce';
import { addUp } from './ruleTogether';
import { ownerApproverName } from './selfApproval';
import type {
  BooksRate,
  Counted,
  PersonRef,
  RuleApplied,
  RulesView,
} from './viewTypes';
import { vndRateView } from './vndRate';

/** The rules in force, read once for all the documents of one request. */
export interface RulesInForce {
  rules: Extract<RulesState, { state: 'inForce' }>;
  people: NamedPerson[];
  ownerName: string | null;
  /** Issue 375: since when the rules on payments count money (ruleMoneyOnce.ts). */
  moneySince: string;
  /** Issue 378: since when they count at the books' rate (ruleRatesOnce.ts). */
  ratesSince: string;
}

export interface Judgement {
  of: Pick<Judged, 'schemaName' | 'name'>;
  /** Null when no rule covers the document. */
  counted: Counted | null;
  applies: RuleApplied[];
  whoCanApprove: PersonRef[];
  signInsChanged: PersonRef[];
  /** Issue 378: some of it is in another currency. */
  foreign: boolean;
  /** Everybody a rule can name who can sign in now. */
  people: PersonRef[];
}

/** Null in a company without rules; throws when they can't be trusted. */
export async function rulesInForce(
  fyo: Fyo,
  preview: PreviewPass | null = null
): Promise<RulesInForce | null> {
  const state = await approvalRules(fyo, preview);
  if (state.state === 'none') return null;
  if (state.state === 'unverified') throw unverifiedRules(state);
  return {
    rules: state,
    people: await namedPeople(fyo, state.people),
    ownerName: await ownerApproverName(fyo),
    ...(await countedSinceOrRefuse(fyo)),
  };
}

/**
 * Issues 375 and 378: when the rules began to count money, and at the books'
 * rate; done here if the file's opening didn't. Until then they can't be trusted: what they count isn't
 * what they will count.
 */
async function countedSinceOrRefuse(
  fyo: Fyo
): Promise<Pick<RulesInForce, 'moneySince' | 'ratesSince'>> {
  let why = '';
  try {
    const moneySince = await countMoneyOnce(fyo);
    const ratesSince = await countRatesOnce(fyo);
    if (moneySince && ratesSince) return { moneySince, ratesSince };
  } catch (error) {
    why = ` (${error instanceof Error ? error.message : String(error)})`;
  }
  throw new AgentToolError(
    'APPROVAL_RULES_UNVERIFIED',
    `The approval rules can't be used yet: this version counts more under them than an older one did, and getting the company file ready for that failed${why}. Nothing was approved or posted. Open the company file again; if it happens again, ask whoever set up Pacioli.`,
    { reason: 'NOT_COUNTED' }
  );
}

/** Issue 375: a decision made before this version counted money. */
const decidedBefore = (by: Decided, since: string) =>
  !(Date.parse(by.decidedAt ?? '') >= Date.parse(since));

/** What the rules count now and didn't when `j` was decided. */
const newlyCounted = (inForce: RulesInForce, j: Judgement, by: Decided) => [
  ...(decidedBefore(by, inForce.moneySince)
    ? [
        {
          version: MONEY_NEED,
          what: 'journal entries that move money on a bank or cash account as payments',
        },
      ]
    : []),
  ...(j.foreign && decidedBefore(by, inForce.ratesSince)
    ? [
        {
          version: RATES_NEED,
          what: "documents in another currency at the books' rate",
        },
      ]
    : []),
];

const exceeds = (counted: Counted, above: string | null) => {
  if (above === null || counted.amount === null) return true;
  const amount = parseUnits(counted.amount);
  const limit = parseUnits(above);
  return amount === null || limit === null || amount > limit;
};

/**
 * The rules that apply to each document, and who can approve it. They are
 * judged in their order: those only being asked for count for the next ones.
 *
 * With a `decision`, only whether it stands is asked, so nothing is added up
 * (ruleTogether.ts) where the answer can't change it:
 * - made under the rules in force, it was judged with what came before it,
 *   and its signature says so. Since then that can only have become less.
 *   But for the books' rate (issue 378): that can have risen. Then the
 *   document's own count is judged at it again, as always; the sum isn't, so
 *   that nothing approved waits again for the documents before it;
 * - made under any rules by somebody whom the rule names, and with a passkey
 *   where it asks for one, it meets the rule.
 *
 * "Only less" holds as long as nothing that stopped counting can count again.
 * Whoever changes one of these has to add up here too:
 * - a replaced request is never decided, and only a waiting one is replaced;
 * - a batch is replaced while it waits, or by its till session, and then
 *   never posts; a lapse ends the whole batch;
 * - a decision from before a version that counts more (`moneySince`, and for
 *   a foreign document `ratesSince`) was judged with less: it is added up;
 * - `rulesVersion` and `rulesHash` are signed, so nobody can claim the skip;
 * - the gate refuses an invoice's automatic payment;
 * - an account changes its name or type only while it has no entries.
 */
export async function judge(
  fyo: Fyo,
  inForce: RulesInForce,
  documents: Judged[],
  decision: (Decided & Decider) | null = null
): Promise<Judgement[]> {
  const { rules, version, hash } = inForce.rules;
  // Issue 375: what each document moves on bank and cash accounts, in order,
  // so that the earlier ones of a batch are taken off for the later ones.
  const ctx =
    rules.some((r) => r.kinds.some((k) => paymentWay(k))) &&
    documents.some(movesMoney)
      ? await moneyContext(fyo, documents)
      : null;
  // Approved together, posted one by one: none lends a rate to the next.
  const rates = new BooksRates(fyo, [
    ...documents,
    ...(decision && 'batchHash' in decision
      ? await documentsIn(fyo, decision.id)
      : []),
  ]);
  const judged = [];
  for (const d of documents) {
    const content = documentContentOf(d.content);
    const paymentType = wayOf(content);
    const moved = ctx && movesMoney(d) ? await movedOf(fyo, d, ctx) : null;
    const covering = rules.filter((r) =>
      r.kinds.some((k) => covers(k, d, paymentType, moved))
    );
    const own = covering.length ? await countedOf(fyo, d) : null;
    /** What each rule counts of it: by its kinds, the largest. */
    const byRule = new Map<string, Counted>();
    for (const r of covering) {
      // Issue 378: at that rule's books' rate; one to any amount needs none.
      let [mine, moves] = [own!, moved];
      if (r.above !== null) {
        const at = rates.for({ rule: r, date: String(content.date ?? '') });
        mine = await countedAtBooks(fyo, d, mine, at);
        moves = moves && (await movedAtBooks(fyo, moves, at));
      }
      byRule.set(
        r.id,
        largestCounted(
          r.kinds.flatMap(
            (k) => countedUnder(k, d, paymentType, mine, moves) ?? []
          )
        )!
      );
    }
    const counted = largestCounted([...byRule.values()]);
    const foreign = foreignOnly(fyo, d.schemaName, content) !== null;
    judged.push({ d, counted, own, moved, covering, byRule, foreign });
  }
  const addsUp = (r: ApprovalRule, foreign: boolean) =>
    r.together > 0 &&
    !(
      decision?.rulesVersion &&
      ((decision.rulesVersion === version &&
        decision.rulesHash === hash &&
        // Issue 375: one made before this version counted money was
        // judged with less than it counts now.
        !decidedBefore(decision, inForce.moneySince) &&
        !(foreign && decidedBefore(decision, inForce.ratesSince))) ||
        meetsRule(r, decision))
    );
  const together = await addUp(
    fyo,
    judged.flatMap(({ d, covering, byRule, foreign }) =>
      covering
        .filter(
          (r) => !exceeds(byRule.get(r.id)!, r.above) && addsUp(r, foreign)
        )
        .map((r) => ({ d, counted: byRule.get(r.id)!, rules: [r] }))
    ),
    judged.map(({ d, own, moved }) => ({ d, counted: own, moved })),
    rates
  );
  const people = [
    { id: OWNER, name: inForce.ownerName },
    ...inForce.people.filter((p) => p.signIn === 'same'),
  ];
  // Issue 414 U3: named, but not able to sign in until the owner's tap.
  const waitsForTap = new Set<string>();
  for (const { id } of people)
    if (await waitsForTapNow(fyo, id)) waitsForTap.add(id);
  return judged.map(({ d, counted, covering, byRule, foreign }) => {
    const applies = covering.flatMap((r): RuleApplied[] => {
      const { id: rule, above, approvers, passkey, deviceBound } = r;
      const asks = {
        rule,
        above,
        approvers,
        ...(passkey ? { passkey } : {}),
        ...(deviceBound ? { deviceBound } : {}),
      };
      const by = together.get(d)?.get(rule);
      const mine = byRule.get(rule)!;
      // Issue 375: what this rule counted, when it isn't the document's count.
      const own = mine === counted ? {} : { counted: mine };
      return exceeds(mine, above)
        ? [{ ...asks, ...own }]
        : by
        ? [{ ...asks, together: by, ...own }]
        : [];
    });
    return {
      of: { schemaName: d.schemaName, name: d.name },
      counted,
      applies,
      whoCanApprove: people
        .filter(({ id }) => applies.every((r) => r.approvers.includes(id)))
        .map(({ id, name }) => ({
          id,
          name,
          ...(waitsForTap.has(id) ? { waitsForTap: true as const } : {}),
        })),
      signInsChanged: inForce.people
        .filter((p) => p.signIn === 'changed')
        .filter((p) => applies.some((r) => r.approvers.includes(p.id)))
        .map(({ id, name }) => ({ id, name })),
      foreign,
      people: people.map(({ id, name }) => ({ id, name })),
    };
  });
}

/** The documents of a batch, by name only. */
async function documentsIn(
  fyo: Fyo,
  batch: string
): Promise<Pick<Judged, 'schemaName' | 'name'>[]> {
  const rows = (await fyo.db.getAllRaw('AgentApprovalBatchItem', {
    fields: ['referenceType', 'referenceName'],
    filters: { batch },
  })) as { referenceType: string; referenceName: string }[];
  return rows.map((r) => ({
    schemaName: r.referenceType,
    name: r.referenceName,
  }));
}

interface Decider {
  approverKind: ApproverKind | null;
  /** Null for the owner's key. */
  approverCredential: string | null;
  /** Issue 360: what their passkey signed; needed where a rule asks. */
  signed?: PasskeyOfDecision;
}

const inList = (r: Pick<RuleApplied, 'approvers'>, by: Decider) =>
  by.approverKind === 'human' &&
  r.approvers.includes(by.approverCredential ?? OWNER);

type AsksForPasskey = Pick<RuleApplied, 'passkey' | 'deviceBound'>;

/** Why the decision lacks the passkey that this rule asks for, or null. */
const lacksPasskey = (
  r: AsksForPasskey,
  { signed }: Decider
): NoPasskey | 'NOT_DEVICE_BOUND' | null => {
  if (!r.passkey) return null;
  if (!signed) return 'NO_PASSKEY';
  if (!signed.ok) return signed.why;
  return r.deviceBound && !signed.deviceBound ? 'NOT_DEVICE_BOUND' : null;
};

const meetsRule = (
  r: Pick<RuleApplied, 'approvers'> & AsksForPasskey,
  by: Decider
) => inList(r, by) && !lacksPasskey(r, by);

/** Whether this decider may approve, or did, under the rules that apply. */
const meets = (j: Judgement, by: Decider) =>
  j.applies.every((r) => inList(r, by));

/** The first of these documents that needs a passkey it doesn't have. */
function firstWithoutPasskey(js: Judgement[], by: Decider) {
  for (const j of js)
    for (const r of j.applies) {
      const why = lacksPasskey(r, by);
      if (why) return { j, rule: r.rule, why };
    }
  return null;
}

const NO_PASSKEY_WORDS: Record<NoPasskey | 'NOT_DEVICE_BOUND', string> = {
  NO_PASSKEY: 'it was approved without one',
  NO_STORED_POSTING:
    "what it posts wasn't stored when it was asked for, so no passkey can sign it",
  OTHER_STATEMENT: "the passkey's signature isn't for this",
  NOT_USABLE: "the passkey was revoked by then, or isn't that person's",
  REVOKED_SINCE: 'the passkey was revoked since',
  NOT_DEVICE_BOUND: 'that passkey can be copied to other devices',
  PASSKEYS_DAMAGED:
    "the record of the passkeys was changed or damaged, so none counts until the owner has looked at the passkeys' page",
};

/** "the owner", "Lan" or "Lan or Minh". */
const peopleWords = (people: PersonRef[]) =>
  people
    .map((p) => (p.id === OWNER ? 'the owner' : p.name ?? p.id))
    .join(' or ');
const rulesWords = (js: Judgement[]) => {
  const rules = [...new Set(js.flatMap((j) => j.applies.map((r) => r.rule)))];
  return `approval rule${rules.length > 1 ? 's' : ''} ${rules.join(' and ')}`;
};
/** Issue 378, A.3: the rules that apply because no rate counts for them. */
const withoutRate = (j: Judgement) =>
  j.applies.filter((r) => (r.counted ?? j.counted)?.why === 'NO_BOOKS_RATE');

/** Why it counts as above every limit, and that this is once. */
const noRateWords = (j: Judgement) => {
  const currency = j.counted!.currency!;
  const rules = withoutRate(j);
  const which = rulesWords([{ ...j, applies: rules }]);
  const who = peopleWords(j.whoCanApprove);
  const how = rules.some((r) => r.passkey) ? ' with a passkey' : '';
  return ` (there is no ${currency} rate yet that counts for ${which}, so its own can't be compared and it counts as above every limit${
    who
      ? `. That is once: after ${who} approved one ${currency} document${how}, having checked its rate, later ones are compared with it`
      : ''
  })`;
};

/**
 * Two rules whose lists share nobody, where one applies only because it has
 * no rate yet: who could be added, so that somebody can approve the first.
 */
const helpWithoutRate = (j: Judgement) => {
  if (!withoutRate(j).length || j.applies.length !== 2) return null;
  const named = (r: RuleApplied) =>
    peopleWords(j.people.filter((p) => r.approvers.includes(p.id)));
  const [a, b] = j.applies;
  return named(a) && named(b)
    ? `add ${named(b)} to rule ${a.rule}, or ${named(a)} to rule ${b.rule}`
    : null;
};
/** "30.00 for 1 EUR", or as a bank prints it: "25400 VND for 1 USD". */
const rateText = (fyo: Fyo, { currency, rate }: BooksRate) => {
  const { vndRate } = vndRateView(fyo, currency, rate);
  return vndRate
    ? `${vndRate} VND for 1 ${companyCurrency(fyo)}`
    : `${rate} for 1 ${currency}`;
};
const countedWords = (fyo: Fyo, j: Judgement) => {
  if (!j.counted || j.applies.every((r) => r.above === null)) return '';
  const money = (amount: string) => fyo.format(fyo.pesa(amount), 'Currency');
  const { amount, what } = j.counted;
  // Issue 375 (rf1's verifier, S2): what it is, not "couldn't be read".
  const beyond = j.counted.why === 'MORE_THAN_HELD' ? j.counted.beyond : null;
  if (beyond)
    return ` (it takes ${beyond.takes} ${beyond.currency} from ${
      beyond.account
    }, which holds ${
      beyond.holds === null
        ? 'no amount that can be read'
        : `${beyond.holds} ${beyond.currency}`
    }: taking more than an account holds counts as above every limit)`;
  const { why, booksRate } = j.counted;
  if (why === 'NO_BOOKS_RATE') return noRateWords(j);
  if (amount === null)
    return ' (its amount could not be read, so it counts as above the limit)';
  const own = `counted: ${money(amount)}${
    what === 'debits' ? ', its debits' : ''
  }${
    booksRate
      ? `, at the books' rate of ${rateText(fyo, booksRate)} from ${
          booksRate.document.name
        }${
          what === 'total' || what === 'orderTotal'
            ? ', as its own rate gives over 5 percent less'
            : ' or its own if higher, as its foreign part posts over 5 percent less'
        }`
      : ''
  }`;
  const by = j.applies.find((r) => r.together)?.together;
  if (!by) return ` (${own})`;
  const { count, documents, days, sum, reason } = by;
  const names = documents.slice(0, 3).map((d) => d.name);
  return ` (${own}; together with ${names.join(', ')}${
    count > names.length ? ` and ${count - names.length} more` : ''
  }, ${by.by === 'party' ? 'also' : `also on ${by.by}`} ${
    by.of
  }, dated or asked for within ${days} days of it: ${
    sum !== null
      ? money(sum)
      : reason
      ? 'too many to add up, so they count as above the limit'
      : 'an amount among them could not be read, so they count as above the limit'
  })`;
};
const labelOf = (j: Judgement) => `${j.of.schemaName} ${j.of.name}`;

const canSignIn = (p: PersonRef) => !p.waitsForTap;
/** Issue 414 U3: those named who wait for the owner's tap, said once. */
const tapWords = (j: Judgement) => {
  const names = j.whoCanApprove
    .filter((p) => p.waitsForTap)
    .map((p) => p.name ?? p.id);
  return names.length
    ? // 339177b3's V3: not every one of them signed in, and with passkeys on
      // nothing is on Home: the place that always says why is Users.
      ` ${names.join(
        ', '
      )} can't sign in to approve yet: Settings, Users says why.`
    : '';
};

/** Who can approve all of these. */
export const whoCanApproveAll = (js: Judgement[]) =>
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
  // Issue 414 U3: one who waits for the owner's tap can't approve yet.
  const none = js.find((j) => !j.whoCanApprove.some(canSignIn));
  if (!none && (!js.length || whoCanApproveAll(js).some(canSignIn))) return;
  const judged = js.filter((j) => j.applies.length);
  throw new AgentToolError(
    'BUSINESS_RULE_VIOLATION',
    none
      ? `${field}: nobody can approve ${labelOf(none)}${countedWords(
          fyo,
          none
        )} under ${rulesWords([
          none,
        ])}: no person who can sign in now is in every list.${tapWords(
          none
        )} Tell the owner${
          helpWithoutRate(none)
            ? `: ${helpWithoutRate(none)!}`
            : ', who has to change the rules'
        }. No approval was requested.`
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
  if (!not.length) return assertPasskey(fyo, js, by, batch);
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

/** Where passkeys sign, for the words and the details; it is no secret. */
function approvalAddress(fyo: Fyo) {
  const origin = fyo.singles.AccountingSettings?.approvalOrigin;
  return typeof origin === 'string' && origin
    ? { words: `at ${origin}`, details: { approveOn: origin } }
    : {
        words: 'at the address for approvals',
        details: {} as { approveOn?: string },
      };
}

/** What helps. While the passkeys are damaged, nobody can give an approval. */
const nextStep = (why: NoPasskey | 'NOT_DEVICE_BOUND', where: string) =>
  why === 'PASSKEYS_DAMAGED'
    ? "Don't request it again: tell the owner."
    : `Request a new approval: it is approved on the approver's own device, ${where}${
        why === 'NOT_DEVICE_BOUND'
          ? ', with a passkey that stays on one device, not one that is synced to others'
          : ''
      }.`;

function assertPasskey(
  fyo: Fyo,
  js: Judgement[],
  by: Decider,
  batch: string | null
) {
  const lacks = firstWithoutPasskey(js, by);
  if (!lacks) return;
  const { j, rule, why } = lacks;
  const what = batch ? `Approval batch ${batch} (${labelOf(j)})` : labelOf(j);
  const where = approvalAddress(fyo);
  throw passkeyRequired(
    `Approval rule ${rule} asks for a passkey: ${what} is approved on the approver's own device, ${
      where.words
    }. ${
      why === 'NO_PASSKEY'
        ? ''
        : why === 'NO_STORED_POSTING'
        ? "What it posts wasn't stored when it was asked for, so no passkey can sign it: ask for approval again. "
        : `This doesn't count: ${NO_PASSKEY_WORDS[why]}. `
    }Nothing was approved; you can still reject it.`,
    { field: 'id', reason: why, ...where.details, ...detailsOf(j) }
  );
}

/** A decision as it is signed, of one document or a batch. */
export type Decided = Omit<Decider, 'signed'> &
  DecisionToCheck &
  (
    | {
        action: ApprovalAction;
        contentHash: string;
        posting: PostingLine[] | null;
      }
    | { batchHash: string }
  );

/** What a passkey has to have signed of it. */
export async function whatWasApproved(
  fyo: Fyo,
  d: Decided
): Promise<WhatWasApproved> {
  if (!('batchHash' in d)) {
    const { action, contentHash, posting } = d;
    return { action, contentHash, postingHash: postingHashOf(posting) };
  }
  // The batch's hash says which of its documents has none; it is checked
  // where the batch is (storedBatchProblem).
  let allPostings = true;
  for (const posting of [null, ''])
    allPostings &&= !(
      await fyo.db.getAllRaw('AgentApprovalBatchItem', {
        fields: ['name'],
        filters: { batch: d.id, posting },
        limit: 1,
      })
    ).length;
  return { batchHash: d.batchHash, allPostings };
}

/** The passkey of a decision; undefined where no rule in force asks for one. */
export async function signedOnDevice(
  fyo: Fyo,
  { rules }: RulesInForce,
  d: Decided
): Promise<PasskeyOfDecision | undefined> {
  if (!rules.rules.some((r) => r.passkey)) return undefined;
  return passkeyOfDecision(
    await readPasskeysAgain(fyo),
    d,
    await whatWasApproved(fyo, d)
  );
}

/**
 * Posting: why this decision, which verifies, doesn't meet the rules in
 * force; null when it does.
 * - A decision names the rules it was made under. Only those in force and
 *   the versions before them count: not what a confirmation put aside.
 * - One from before there were rules names none, and posts only what no rule
 *   covers.
 * - Issue 360: where a rule asks for a passkey, it has to have signed this very
 *   decision, whoever made it and under whatever rules.
 * - Whoever was revoked before the decision never decided. A sign-in that was
 *   changed since is no reason: the decision verifies, so it was made while
 *   the sign-in was theirs, and `assertSignInKnown` lets no new one through.
 */
function decisionRefused(
  fyo: Fyo,
  inForce: RulesInForce,
  j: Judgement,
  by: Decided & Decider
): AgentToolError | null {
  const { rules, people } = inForce;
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
      `without the approval rules (before there were any, or with an older Pacioli), and ${rulesWords(
        [j]
      )} now asks for a decision by ${who}`
    );
  if (!meets(j, by)) {
    const newly = newlyCounted(inForce, j, by);
    const what = newly.map((n) => n.what).join(', and ');
    const rate = [j.counted, ...j.applies.map((r) => r.counted)].find(
      (c) => c?.booksRate
    )?.booksRate;
    const e = no(
      'NOT_MET',
      `not by somebody ${rulesWords([j])} asks for: ${who}${
        rate
          ? `. The books' rate of ${rate.currency} is now ${rateText(
              fyo,
              rate
            )} (${rate.document.schemaName} ${
              rate.document.name
            }), and it counts at that. Change nothing, also not its rate`
          : ''
      }${what ? `. It was approved before this version counted ${what}` : ''}`
    );
    // Issue 375: the same reason, so an agent does as before; and why.
    if (newly.length)
      Object.assign(e.details!, {
        countsSince: `${newly[newly.length - 1].version}: ${what}`,
      });
    if (rate) Object.assign(e.details!, { booksRate: rate });
    return e;
  }
  const lacks = firstWithoutPasskey([j], by);
  const where = approvalAddress(fyo);
  if (lacks)
    return passkeyRequired(
      `${labelOf(j)} is approved (${by.id}), but approval rule ${
        lacks.rule
      } asks for a passkey, and ${
        NO_PASSKEY_WORDS[lacks.why]
      }. Nothing was posted. ${nextStep(lacks.why, where.words)}`,
      {
        field: 'name',
        approvalId: by.id,
        reason: lacks.why,
        requestAgain: lacks.why !== 'PASSKEYS_DAMAGED',
        ...where.details,
        ...detailsOf(j),
      }
    );
  return null;
}

/**
 * Issue 360, for `get_company_context`: with passkeys, what the owner's key
 * loosens waits for a passkey, whether or not there are rules. Null otherwise.
 */
export async function passkeysBrief(fyo: Fyo) {
  if (getPostingGate(fyo)?.id === WHATIF_GATE_ID) return null;
  if (!(await passkeyMode(fyo))) return null;
  return {
    ownerChangesNeedPasskey: true as const,
    approveOn: approvalAddress(fyo).details.approveOn ?? null,
  };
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
  const banks = [...(await bankAccounts(fyo))];
  const nameOf = (id: string) =>
    id === OWNER ? ownerName : people.find((p) => p.id === id)?.name ?? null;
  const { decisions, more } = await approvedWithoutRules(fyo);
  const changed = people
    .filter((p) => p.signIn === 'changed')
    .map(({ id, name }) => ({
      id,
      name,
      rules: rules.rules
        .filter((r) => r.approvers.includes(id))
        .map((r) => r.id),
    }))
    .filter((p) => p.rules.length);
  return {
    state: 'inForce' as const,
    version: rules.version,
    // What the owner has to be told, each only where there is something. The
    // owner's own pages say it too, whatever the agent does.
    ...(rules.confirmedHere ? {} : { confirmedHere: false as const }),
    ...(decisions.length
      ? { approvedWithoutRules: decisions.length + more }
      : {}),
    ...(changed.length ? { signInsChanged: changed } : {}),
    rules: rules.rules.map((r) => ({
      rule: r.id,
      kinds: r.kinds,
      // Issue 375: each kind in the page's words, in the order of `kinds`.
      covers: r.kinds.map((k) => kindCovers(k, banks)),
      above: r.above,
      // Days in which one party's documents are added up; 0: each by itself.
      together: r.together,
      approvers: r.approvers.map((a) => ({ id: a, name: nameOf(a) })),
      ...(r.passkey ? { passkey: true } : {}),
      ...(r.deviceBound ? { deviceBound: true } : {}),
    })),
  };
}

/**
 * Whether these documents, approved as they were asked for, may post on this
 * decision; the first refusal, or null.
 */
export async function refusalUnder(
  fyo: Fyo,
  inForce: RulesInForce,
  documents: Judged[],
  decision: Decided
): Promise<AgentToolError | null> {
  const by = {
    ...decision,
    signed: await signedOnDevice(fyo, inForce, decision),
  };
  for (const j of await judge(fyo, inForce, documents, by)) {
    const refused = decisionRefused(fyo, inForce, j, by);
    if (refused) return refused;
  }
  return null;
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
  const js = await judge(fyo, inForce, documents);
  const refused =
    decided && (await refusalUnder(fyo, inForce, documents, decided));
  const applying = js.filter((j) => j.applies.length);
  const once = <T>(all: T[], key: (v: T) => string) => [
    ...new Map(all.map((v) => [key(v), v])).values(),
  ];
  // A batch names each rule once: with what was added up, if it was for any
  // document, and of those the last one.
  const added = (r: RuleApplied) => Number(!!r.together);
  const changed = once(
    applying.flatMap((j) => j.signInsChanged),
    (p) => p.id
  );
  return {
    ...(applying.length
      ? {
          rulesApply: once(
            applying
              .flatMap((j) =>
                // In a batch, whose sum it is.
                j.applies.map((a) =>
                  a.together && documents.length > 1 ? { ...a, of: j.of } : a
                )
              )
              .sort((a, b) => added(a) - added(b)),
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
    ...(refused
      ? {
          rulesNotMet: refused.message,
          rulesNotMetCode: refused.code,
          rulesNotMetReason: refused.details?.reason as string,
        }
      : {}),
  };
}
