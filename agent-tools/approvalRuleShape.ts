/**
 * Issue 359: what an approval rule is, and the one form it is kept in. Who
 * keeps the rules, and whether they can be trusted: approvalRules.ts.
 */
import { ModelNameEnum } from 'models/types';
import { POSTABLE_SCHEMAS } from './approvals';
import { AgentToolError } from './errors';
import type { ApprovalRule, RuleAction, RuleKind } from './ruleViewTypes';
import { canonical } from './store';

export type { ApprovalRule, RuleAction, RuleKind };

export const OWNER = 'owner';
export const DEFAULT_TOGETHER = 7;
export const MAX_TOGETHER = 366;
export const MAX_RULES = 50;
const MAX_LIST = 50;
const PURCHASE_ORDER = ModelNameEnum.PurchaseOrder;
/** Issue 375: the invoices whose notes have a kind of their own. */
const NOTES_OF: readonly string[] = [
  ModelNameEnum.SalesInvoice,
  ModelNameEnum.PurchaseInvoice,
];

const wrong = (field: string, message: string) =>
  new AgentToolError('VALIDATION_ERROR', `${field}: ${message}`, {
    field,
    issues: [{ field, message }],
  });

function onlyKeys(v: unknown, field: string, keys: string[]) {
  if (!v || typeof v !== 'object' || Array.isArray(v))
    throw wrong(field, 'an object');
  const extra = Object.keys(v).filter((k) => !keys.includes(k));
  if (extra.length) throw wrong(field, `unknown: ${extra.join(', ')}`);
  return v as Record<string, unknown>;
}

function list(v: unknown, field: string): unknown[] {
  if (!Array.isArray(v) || !v.length || v.length > MAX_LIST)
    throw wrong(field, `a list of 1 to ${MAX_LIST}`);
  return v;
}

function kindOf(v: unknown, field: string): RuleKind {
  const k = onlyKeys(v, field, [
    'schemaName',
    'action',
    'paymentType',
    'isReturn',
  ]);
  const { schemaName, action, paymentType, isReturn } = k;
  const posts =
    schemaName === 'any' ||
    (POSTABLE_SCHEMAS as readonly unknown[]).includes(schemaName);
  const fits =
    action === 'confirm'
      ? schemaName === PURCHASE_ORDER
      : (action === 'submit' || action === 'cancel') && posts;
  if (!fits)
    throw wrong(
      field,
      `a document that posts (${POSTABLE_SCHEMAS.join(
        ', '
      )}, or any) with submit or cancel, or ${PURCHASE_ORDER} with confirm`
    );
  if (isReturn !== undefined) {
    // Issue 375: a kind that covers less ("invoices but not notes") isn't
    // asked for, so only true.
    if (
      isReturn !== true ||
      paymentType !== undefined ||
      action !== 'submit' ||
      !NOTES_OF.includes(schemaName as string)
    )
      throw wrong(
        `${field}.isReturn`,
        'true, for SalesInvoice or PurchaseInvoice with submit; leave it out for invoices and notes alike'
      );
    return {
      schemaName: schemaName as string,
      action: 'submit',
      isReturn: true,
    };
  }
  if (paymentType === undefined)
    return { schemaName: schemaName as string, action: action as RuleAction };
  if (
    schemaName !== ModelNameEnum.Payment ||
    (paymentType !== 'pay' && paymentType !== 'receive')
  )
    throw wrong(`${field}.paymentType`, 'pay or receive, for Payment only');
  return { schemaName, action: action as RuleAction, paymentType };
}

/** A plain amount above zero, without needless zeros: "50000000", "0.5". */
function amountOf(v: unknown, field: string): string | null {
  if (v === undefined || v === null) return null;
  const m =
    typeof v === 'string' ? /^(\d{1,18})(?:\.(\d{1,6}))?$/.exec(v) : null;
  if (!m || /^[0.]*$/.test(v as string))
    throw wrong(field, 'an amount above zero as text, such as "50000000"');
  const whole = m[1].replace(/^0+(?=\d)/, '');
  const part = (m[2] ?? '').replace(/0+$/, '');
  return part ? `${whole}.${part}` : whole;
}

function yesOrNo(v: unknown, field: string): true | undefined {
  if (v === undefined || v === false) return undefined;
  if (v !== true) throw wrong(field, 'true or false');
  return v;
}

/**
 * The rules as they are kept: checked, in one form, numbered R1, R2, … in
 * their order. `people`: the named approvers who can sign in now; null when
 * reading a saved version, whose people may have been revoked since.
 */
export function parseRules(
  value: unknown,
  people: readonly string[] | null
): ApprovalRule[] {
  if (!Array.isArray(value) || value.length > MAX_RULES)
    throw wrong('approvalRules', `a list of at most ${MAX_RULES} rules`);
  return value.map((v, i) => {
    const at = `approvalRules.${i}`;
    const r = onlyKeys(v, at, [
      'kinds',
      'above',
      'approvers',
      'together',
      'passkey',
      'deviceBound',
    ]);
    const kinds = list(r.kinds, `${at}.kinds`).map((k, j) =>
      kindOf(k, `${at}.kinds.${j}`)
    );
    if (new Set(kinds.map(canonical)).size !== kinds.length)
      throw wrong(`${at}.kinds`, 'each kind once');
    const approvers = list(r.approvers, `${at}.approvers`);
    for (const a of approvers)
      if (
        a !== OWNER &&
        !(people
          ? people.includes(a as string)
          : typeof a === 'string' && /^APC-\d+$/.test(a))
      )
        throw wrong(
          `${at}.approvers`,
          `owner, or the id of a named approver who can sign in; not ${JSON.stringify(
            a
          )}`
        );
    if (new Set(approvers).size !== approvers.length)
      throw wrong(`${at}.approvers`, 'each person once');
    const together = r.together === undefined ? DEFAULT_TOGETHER : r.together;
    if (
      !Number.isInteger(together) ||
      (together as number) < 0 ||
      (together as number) > MAX_TOGETHER
    )
      throw wrong(`${at}.together`, `whole days, 0 to ${MAX_TOGETHER}`);
    const passkey = yesOrNo(r.passkey, `${at}.passkey`);
    const deviceBound = yesOrNo(r.deviceBound, `${at}.deviceBound`);
    if (deviceBound && !passkey)
      throw wrong(`${at}.deviceBound`, 'only with passkey');
    return {
      id: `R${i + 1}`,
      kinds,
      above: amountOf(r.above, `${at}.above`),
      approvers: approvers as string[],
      together: together as number,
      // Only where they are asked for: a rule without them is kept as before.
      ...(passkey ? { passkey } : {}),
      ...(deviceBound ? { deviceBound } : {}),
    };
  });
}

/**
 * The rules of a saved version, or null when they aren't in the form
 * Pacioli writes. A part that this version doesn't know isn't skipped: the
 * rule would then ask for less than its owner meant.
 */
export function savedRules(json: string): ApprovalRule[] | null {
  try {
    const kept = JSON.parse(json) as Record<string, unknown>[];
    const rules = parseRules(
      kept.map((r) =>
        Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'id'))
      ),
      null
    );
    return canonical(rules) === json ? rules : null;
  } catch {
    return null;
  }
}
