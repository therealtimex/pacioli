/**
 * Issue 253, step 3: the form for money received or paid on one invoice. The
 * person enters the money that moved; what the server's tool calls `amount` is
 * what is settled, with the `writeoff` as a part of it, and is worked out here.
 */
import type { FormIssue } from './draftForm';
import { typedIssue, typedValue } from './typedNumber';
import { roundUnits, toUnits, unitsToString } from './money';

export type Rest = '' | 'keep' | 'writeoff';

export interface PaymentForm {
  /** The money that moved. */
  money: string;
  date: string;
  cashAccount: string;
  paymentMethod: string;
  referenceId: string;
  clearanceDate: string;
  /** What is with the part that is left: nothing is chosen for the person. */
  rest: Rest;
}

export interface PaymentSettings {
  enablePartialPayment: boolean;
  writeOffAccount: string | null;
  /** Nothing dated on or before it can be asked for. */
  lockDate?: string | null;
}

export interface PaymentMethodRow {
  name: string;
  type: string;
  account: string | null;
}

/** What the draft would do, as exact amounts; null with no usable amount. */
export interface PaymentParts {
  money: string;
  /** What is left beside the money; "0.00" for all of it. */
  left: string;
  hasRest: boolean;
  writeoff: string;
  settled: string;
  openAfter: string;
}

export function newPaymentForm(
  today: string,
  settings: PaymentSettings,
  accounts: string[],
  methods: PaymentMethodRow[]
): PaymentForm {
  const method = methods.length === 1 ? methods[0] : null;
  return {
    money: '',
    date: today,
    cashAccount: accounts.length === 1 ? accounts[0] : '',
    paymentMethod: method?.name ?? '',
    referenceId: '',
    clearanceDate: today,
    // Never a write-off that nobody chose.
    rest: settings.enablePartialPayment ? 'keep' : '',
  };
}

/**
 * Issue 420: an old file's invoice can be open by 177.87275. The nearest whole
 * amount pays it in full, as the server settles it; at exactly half, both do.
 */
const payable = (open: string, decimals: number) =>
  roundUnits(toUnits(open) ?? 0n, decimals);
function paysAll(money: bigint, open: string, decimals: number) {
  const off = money - (toUnits(open) ?? 0n);
  const unit = toUnits('1')! / 10n ** BigInt(decimals);
  return (
    2n * (off < 0n ? -off : off) <=
    (roundUnits(money, decimals) === money ? unit : 0n)
  );
}

export function paymentParts(
  form: PaymentForm,
  open: string,
  decimals: number
): PaymentParts | null {
  const [money, all] = [
    toUnits(typedValue(form.money, decimals)),
    payable(open, decimals),
  ];
  if (!money || !all || money < 0n || money > all) return null;
  const left = paysAll(money, open, decimals) ? 0n : all - money;
  const writeoff = left && form.rest === 'writeoff' ? left : 0n;
  return {
    money: unitsToString(money),
    left: unitsToString(left),
    hasRest: left > 0n,
    writeoff: unitsToString(writeoff),
    settled: unitsToString(money + writeoff),
    openAfter: unitsToString(left - writeoff),
  };
}

/** Neither choice for the rest can be made: the settings have to come first. */
export const isStuck = (
  parts: PaymentParts | null,
  settings: PaymentSettings
) =>
  Boolean(
    parts?.hasRest &&
      !settings.enablePartialPayment &&
      !settings.writeOffAccount
  );

/** A method that goes through the bank has a reference and the bank's day. */
export const isBankMethod = (name: string, methods: PaymentMethodRow[]) =>
  methods.some((m) => m.name === name && m.type === 'Bank');

export function paymentIssues(
  form: PaymentForm,
  open: string,
  settings: PaymentSettings,
  methods: PaymentMethodRow[],
  decimals: number
): FormIssue[] {
  const out: FormIssue[] = [];
  const add = (field: string, key: string, params?: FormIssue['params']) =>
    out.push({ field, key, ...(params ? { params } : {}) });
  const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const money = toUnits(typedValue(form.money, decimals));
  const wrong = typedIssue(form.money, decimals);
  if (wrong) out.push({ field: 'amount', ...wrong });
  else if (!money || money < 0n) add('amount', 'payForm.issue.money');
  else if (money > payable(open, decimals))
    add('amount', 'payForm.issue.tooMuch', {
      open: unitsToString(payable(open, decimals)),
    });
  if (!isDay(form.date)) add('date', 'draft.issue.date');
  else if (settings.lockDate && form.date <= settings.lockDate)
    add('date', 'payForm.issue.closed', { date: settings.lockDate });
  if (!form.cashAccount) add('cashAccount', 'payForm.issue.account');
  if (!form.paymentMethod) add('paymentMethod', 'payForm.issue.method');
  if (isBankMethod(form.paymentMethod, methods)) {
    if (!form.referenceId.trim()) add('referenceId', 'payForm.issue.reference');
    if (!isDay(form.clearanceDate)) add('clearanceDate', 'draft.issue.date');
  }
  if (paymentParts(form, open, decimals)?.hasRest && !form.rest)
    add('rest', 'payForm.issue.rest');
  return out;
}

export function paymentBody(
  form: PaymentForm,
  invoice: { schemaName: string; name: string; open: string },
  methods: PaymentMethodRow[],
  decimals: number,
  draftedBy: string,
  idempotencyKey: string
): Record<string, unknown> {
  const parts = paymentParts(form, invoice.open, decimals)!;
  return {
    draftedBy,
    idempotencyKey,
    invoiceType: invoice.schemaName,
    invoice: invoice.name,
    // As it was shown: refused if another amount is open by now.
    open: invoice.open,
    amount: parts.settled,
    ...(toUnits(parts.writeoff) ? { writeoff: parts.writeoff } : {}),
    date: form.date,
    cashAccount: form.cashAccount,
    paymentMethod: form.paymentMethod,
    ...(isBankMethod(form.paymentMethod, methods)
      ? {
          referenceId: form.referenceId.trim(),
          clearanceDate: form.clearanceDate,
        }
      : {}),
  };
}

/** What the form showed of its invoice: what is open, and the drafts waiting. */
export interface Shown {
  open: string | null;
  waiting: string[];
}
/**
 * Before a save, the invoice as it is now beside what the form showed. A draft
 * that came since stops the save, and then an amount that changed too is said
 * with it: the next save goes by the new one. An amount alone is the server's
 * to compare.
 */
export function cameSince(
  was: Shown,
  now: Shown
): { openBefore: string | null } | null {
  if (!now.waiting.some((x) => !was.waiting.includes(x))) return null;
  return { openBefore: now.open === was.open ? null : was.open };
}
