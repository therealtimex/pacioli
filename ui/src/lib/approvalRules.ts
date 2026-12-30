/**
 * Issue 359: the approval rules on the owner's page (pages/ApprovalRules.vue):
 * a rule in words, the form it is written in, and what the owner should know
 * of a rule before saving it. The server checks and judges
 * (agent-tools/approvalRules.ts, ruleJudgement.ts); this only says.
 */
import type {
  ApprovalRule,
  MayBeNamed,
  RuleAction,
  RuleKind,
} from '../../../agent-tools/ruleViewTypes';
import type { PersonRef, RulesView } from '../../../agent-tools/viewTypes';
import { listNames } from './companies';
import { typedIssue, typedValue } from './typedNumber';
import type { TypedIssue } from './typedNumber';

/** What lib/api answers with. */
export type {
  RulesPageView,
  RulesPreview,
} from '../../../agent-tools/ruleViewTypes';

type Tr = (key: string, params?: Record<string, string | number>) => string;
type Trn = (
  key: string,
  count: number,
  params?: Record<string, string | number>
) => string;

/** A rule before it is saved: it has no number yet. */
export type RuleToSave = Omit<ApprovalRule, 'id'>;

export const OWNER = 'owner';
export const TOGETHER_DAYS = 7;
export const TOGETHER_MAX = 366;

/** One choice of the form: `submit:Payment:pay`. */
type KindCode = string;
const POSTS = [
  'Payment:pay',
  'Payment:receive',
  'PurchaseInvoice',
  // Issue 375 (Product/UX, PRODUCTUX-1.md): a note's own kind, posted only.
  'PurchaseInvoice:return',
  'SalesInvoice',
  'SalesInvoice:return',
  'JournalEntry',
  'PurchaseReceipt',
  'Shipment',
  'StockMovement',
] as const;
export const ORDER: KindCode = 'confirm:PurchaseOrder';
export const kindChoices = (action: 'submit' | 'cancel'): KindCode[] =>
  POSTS.filter((k) => action === 'submit' || !k.endsWith(':return')).map(
    (k) => `${action}:${k}`
  );
export const everything = (action: 'submit' | 'cancel'): KindCode =>
  `${action}:any`;

const DIRECTIONS = { pay: 'Pay', receive: 'Receive' } as const;
/** The document of a kind, in words. */
export function kindName(t: Tr, k: RuleKind | KindCode): string {
  const { schemaName, paymentType, isReturn } =
    typeof k === 'string' ? kindsOfCode(k) : k;
  if (schemaName === 'any') return t('rules.kind.any');
  // Issue 375: a note's own kind (credit note, debit note).
  return t(
    paymentType
      ? `docType.Payment.${DIRECTIONS[paymentType]}`
      : isReturn
      ? `docType.${schemaName}.return`
      : `docType.${schemaName}`
  );
}
function kindsOfCode(code: KindCode): RuleKind {
  const [action, schemaName, more] = code.split(':');
  return {
    schemaName,
    action: action as RuleAction,
    ...(more === 'return'
      ? { isReturn: true as const }
      : more
      ? { paymentType: more as 'pay' | 'receive' }
      : {}),
  };
}

/* ------------------------------------------------------------------ */
/* A rule in words                                                     */
/* ------------------------------------------------------------------ */

/** What it is for, a line for each action. */
export function whatLines(t: Tr, kinds: RuleKind[]): string[] {
  return (['submit', 'cancel', 'confirm'] as const).flatMap((action) => {
    const its = kinds.filter((k) => k.action === action);
    return its.length
      ? [
          t(`rules.what.${action}`, {
            kinds: its.map((k) => kindName(t, k)).join(', '),
          }),
        ]
      : [];
  });
}

export function ruleLines(
  { t, tn }: { t: Tr; tn: Trn },
  rule: RuleToSave,
  amount: (v: string) => string,
  nameOf: (id: string) => string
): string[] {
  return [
    ...whatLines(t, rule.kinds),
    rule.above === null
      ? t('rules.amount.any')
      : t('rules.amount.above', { amount: amount(rule.above) }),
    t(rule.approvers.length > 1 ? 'rules.who.some' : 'rules.who.only', {
      people: rule.approvers.map(nameOf).join(', '),
    }),
    // To any amount, nothing is added up.
    ...(rule.above === null
      ? []
      : [
          rule.together
            ? tn('rules.together', rule.together)
            : t('rules.togetherNot'),
        ]),
    ...(rule.passkey ? [t('rules.passkey')] : []),
    ...(rule.deviceBound ? [t('rules.deviceBound')] : []),
  ];
}

/* ------------------------------------------------------------------ */
/* What the owner should know of a rule                                */
/* ------------------------------------------------------------------ */

const has = (
  rule: RuleToSave,
  action: RuleAction,
  schemaName: string,
  paymentType?: 'pay' | 'receive'
) =>
  rule.kinds.some(
    (k) =>
      k.action === action &&
      (k.schemaName === schemaName ||
        (k.schemaName === 'any' && action !== 'confirm')) &&
      (!k.paymentType || !paymentType || k.paymentType === paymentType)
  );

/** Keys of `rules.note.*` (issue 385: each has words in every language). */
export type RuleNote =
  | 'any'
  | 'paysBankCashIn'
  | 'paysBankCash'
  | 'billTwice'
  | 'saleTwice'
  | 'orderTwice'
  | 'walkIn'
  | 'passkey';

/** Keys of `rules.note.*`, in the order they are said. */
export function ruleNotes(rule: RuleToSave, hasTill: boolean): RuleNote[] {
  const notes: RuleNote[] = [];
  const all = rule.kinds.some((k) => k.schemaName === 'any');
  if (all && !has(rule, 'confirm', 'PurchaseOrder')) notes.push('any');
  // Issue 375: a rule on payments holds money that entries move on Bank or
  // Cash accounts; the note says what it doesn't (the release notes' Look 3).
  if (has(rule, 'submit', 'Payment') && !has(rule, 'submit', 'JournalEntry'))
    notes.push(
      has(rule, 'submit', 'Payment', 'receive')
        ? 'paysBankCashIn'
        : 'paysBankCash'
    );
  const sums = rule.above !== null && rule.together > 0;
  if (sums) {
    const bill = has(rule, 'submit', 'PurchaseInvoice');
    if (bill && has(rule, 'submit', 'Payment', 'pay')) notes.push('billTwice');
    if (
      has(rule, 'submit', 'SalesInvoice') &&
      has(rule, 'submit', 'Payment', 'receive')
    )
      notes.push('saleTwice');
    if (bill && has(rule, 'confirm', 'PurchaseOrder')) notes.push('orderTwice');
    if (
      hasTill &&
      (has(rule, 'submit', 'SalesInvoice') ||
        has(rule, 'submit', 'Shipment') ||
        has(rule, 'submit', 'Payment', 'receive'))
    )
      notes.push('walkIn');
  }
  if (rule.passkey) notes.push('passkey');
  return notes;
}

/* ------------------------------------------------------------------ */
/* The form                                                            */
/* ------------------------------------------------------------------ */

export interface RuleForm {
  kinds: KindCode[];
  limit: 'above' | 'any';
  above: string;
  approvers: string[];
  sum: 'days' | 'each';
  days: string;
  /** Issue 360: only with a passkey; and only one that can't be copied. */
  passkey: boolean;
  deviceBound: boolean;
}

export const emptyForm = (): RuleForm => ({
  kinds: [],
  limit: 'above',
  above: '',
  approvers: [],
  sum: 'days',
  days: String(TOGETHER_DAYS),
  passkey: false,
  deviceBound: false,
});

const codesOf = (k: RuleKind): KindCode[] =>
  k.schemaName === 'Payment'
    ? (k.paymentType ? [k.paymentType] : ['pay', 'receive']).map(
        (p) => `${k.action}:Payment:${p}`
      )
    : k.isReturn
    ? [`${k.action}:${k.schemaName}:return`]
    : [`${k.action}:${k.schemaName}`];

const kindKey = (k: RuleKind) =>
  JSON.stringify([k.schemaName, k.action, k.paymentType ?? '', !!k.isReturn]);

/**
 * Issue 375 (lead, after PRODUCTUX-1.md): whether the form can show this
 * rule as it is. Every kind has to come back from its boxes the same, or
 * the form would rewrite the rule on saving: such a rule isn't opened in
 * the form, and the page says why.
 */
export const formHolds = (rule: RuleToSave): boolean =>
  rule.kinds.every((k) => {
    const back = kindsOf(codesOf(k));
    return back.length === 1 && kindKey(back[0]) === kindKey(k);
  });

export const formOf = (rule: RuleToSave): RuleForm => ({
  kinds: [...new Set(rule.kinds.flatMap(codesOf))],
  limit: rule.above === null ? 'any' : 'above',
  above: rule.above ?? '',
  approvers: [...rule.approvers],
  sum: rule.together ? 'days' : 'each',
  days: String(rule.together || TOGETHER_DAYS),
  passkey: !!rule.passkey,
  deviceBound: !!rule.deviceBound,
});

/** Both ways of a payment are kept as one kind; "everything" as itself. */
function kindsOf(codes: KindCode[]): RuleKind[] {
  const out: RuleKind[] = [];
  for (const action of ['submit', 'cancel'] as const) {
    if (codes.includes(everything(action))) {
      out.push({ schemaName: 'any', action });
      continue;
    }
    const its = kindChoices(action).filter((c) => codes.includes(c));
    const both = its.filter((c) => c.includes(':Payment:')).length === 2;
    if (both) out.push({ schemaName: 'Payment', action });
    for (const c of its)
      if (!both || !c.includes(':Payment:')) out.push(kindsOfCode(c));
  }
  if (codes.includes(ORDER)) out.push(kindsOfCode(ORDER));
  return out;
}

export const ruleOf = (f: RuleForm, decimals: number): RuleToSave => ({
  kinds: kindsOf(f.kinds),
  above: f.limit === 'any' ? null : typedValue(f.above, decimals),
  approvers: [...f.approvers],
  together: f.sum === 'each' ? 0 : Number(f.days),
  ...(f.passkey ? { passkey: true } : {}),
  ...(f.passkey && f.deviceBound ? { deviceBound: true } : {}),
});

export type RuleFields = 'kinds' | 'above' | 'approvers' | 'days';
/** Why it can't be a rule yet, by field, as keys. */
export function formIssues(
  f: RuleForm,
  decimals: number
): Partial<Record<RuleFields, TypedIssue>> {
  const out: Partial<Record<RuleFields, TypedIssue>> = {};
  if (!kindsOf(f.kinds).length) out.kinds = { key: 'rules.issue.kinds' };
  if (f.limit === 'above') {
    const wrong = typedIssue(f.above, decimals);
    if (wrong) out.above = wrong;
    else if (!/[1-9]/.test(f.above)) out.above = { key: 'rules.issue.above' };
  }
  if (!f.approvers.length) out.approvers = { key: 'rules.issue.approvers' };
  if (f.limit === 'above' && f.sum === 'days') {
    const days = f.days.trim();
    if (!/^\d+$/.test(days) || +days < 1 || +days > TOGETHER_MAX)
      out.days = { key: 'rules.issue.days' };
  }
  return out;
}

/** Whom the form offers: who can be named, and who the rule has already. */
export function peopleChoices(
  mayBeNamed: MayBeNamed[],
  chosen: string[],
  nameOf: (id: string) => string
): { id: string; name: string; not: MayBeNamed['not'] | 'gone' }[] {
  const known = new Set(mayBeNamed.map((p) => p.id));
  return [
    { id: OWNER, name: nameOf(OWNER), not: null },
    ...mayBeNamed,
    ...chosen
      .filter((id) => id !== OWNER && !known.has(id))
      .map((id) => ({ id, name: nameOf(id), not: 'gone' as const })),
  ];
}

/** The same rules, whatever their numbers. */
export const sameRules = (a: RuleToSave[], b: RuleToSave[]) =>
  JSON.stringify(a.map(bare)) === JSON.stringify(b.map(bare));
/** Without its number, which it gets when it is saved; all else is kept. */
export const bare = (rule: RuleToSave & { id?: string }): RuleToSave => {
  const { kinds, above, approvers, together, passkey, deviceBound } = rule;
  return {
    ...{ kinds, above, approvers, together },
    ...(passkey ? { passkey } : {}),
    ...(deviceBound ? { deviceBound } : {}),
  };
};

/**
 * Why Approve isn't offered to this sign-in (`block.*`): the server refuses it
 * all the same. A sign-in without an id is the owner's.
 */
export function rulesBlockers(
  r: { status: string } & RulesView,
  credential: string | null
): string[] {
  if (r.status !== 'pending') return [];
  if (r.rulesUnverified) return ['block.rulesUnverified'];
  if (!r.whoCanApprove) return [];
  if (!r.whoCanApprove.length) return ['block.rulesNobody'];
  return r.whoCanApprove.some((p) => p.id === (credential ?? OWNER))
    ? []
    : ['block.rulesOthers'];
}

export const personName = (t: Tr) => (p: PersonRef) =>
  p.id === OWNER ? p.name ?? t('rules.request.owner') : p.name ?? p.id;

/**
 * Where the decision is made: under which rule only who can approve
 * (Product/UX on issue 359: not only at the top of a long page).
 */
export function rulesReason(
  r: { status: string } & RulesView,
  credential: string | null,
  { t, tn, lang }: { t: Tr; tn: Trn; lang: string }
): string | null {
  const [block] = rulesBlockers(r, credential);
  if (block === 'block.rulesNobody')
    // Finding AO (v0.4.59): nobody left, because they made it.
    return r.madeIt?.length
      ? t('rules.request.nobodyMadeIt', {
          names: listNames(r.madeIt.map(personName(t)), lang, 'conjunction'),
        })
      : t('rules.request.nobody');
  if (block !== 'block.rulesOthers') return null;
  const rules = [...new Set((r.rulesApply ?? []).map((a) => a.rule))];
  return tn('rules.request.only', rules.length, {
    rules: rules.join(', '),
    people: listNames(r.whoCanApprove!.map(personName(t)), lang, 'disjunction'),
  });
}
