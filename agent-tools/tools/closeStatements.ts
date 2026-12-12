/**
 * v121 (#124, lead's decision 12-12): the close check's statement
 * completeness, kept apart from `ready` (operational: drafts, approvals,
 * bank lines, balanced). For a company in Vietnam whose own statements
 * apply, the period's profit statement (B02) over fromDate..toDate and its
 * position statement (B01) at toDate are read; each account a statement
 * leaves out (`leftOut`) with a non-zero figure in its own column is a
 * warning: the amount, the B01/B02 gap it explains, and the way out. A
 * warning clears once the figure is resolved (611 allocated or closed).
 *
 * Reading only: nothing posts, rounds or values differently.
 */
import { accountLabels, labelOf } from 'models/baseModels/Account/accountLabel';
import { findForm } from 'regional/forms';
import { getCurrencyMinorUnit } from 'utils/currency';
import { AgentToolError } from '../errors';
import { companyCurrency } from '../helpers';
import { ReadTool } from '../types';
import { formApplies, readStatutoryForm } from './forms';

type Ctx = Parameters<ReadTool['run']>[0];

/** Each regime's pair: B02 (the period's), B01 (at its end). */
const PAIRS: { profit: string; position: string }[] = [
  { profit: 'VN-B02-DNN', position: 'VN-B01a-DNN' },
  { profit: 'VN-B02-DN', position: 'VN-B01-DN' },
];

export interface StatementWarning {
  form: string;
  account: string;
  accountNumber: string | null;
  label: string;
  /** The figure left out (debit positive): the period's, or B01's balance. */
  amount: string;
  /**
   * B02 only: how much higher (positive) or lower (negative) B02's profit
   * is than the books' income less expenses, because of this account.
   */
  profitEffect?: string;
  words: { local: string; en: string };
}

export interface StatementCompleteness {
  forms: { form: string; fromDate?: string; toDate?: string; asOf?: string }[];
  complete: boolean;
  warnings: StatementWarning[];
  /** A statement that couldn't be read for the period, and why. */
  unread?: { form: string; reason: string; message: string }[];
}

/** Grouped by thousands, to the currency's minor unit, without a sign. */
function amountWords(amount: string, currency: string, lang: 'en' | 'vi') {
  const n = Math.abs(Number(amount));
  const d = getCurrencyMinorUnit(currency)?.decimals ?? 2;
  const s = n.toLocaleString('en-US', {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
  const local =
    lang === 'vi'
      ? s
          .replace(/,/g, '\u0001')
          .replace(/\./g, ',')
          .replace(/\u0001/g, '.')
      : s;
  return `${local} ${currency}`;
}

const vnDate = (iso: string) => iso.split('-').reverse().join('/');

/** The account named once: a stored name already starts with its number. */
export function accountWords(account: string, label: string) {
  return label === account || label.startsWith(`${account} `)
    ? label
    : `${account} (${label})`;
}

export function profitWarningWords(w: {
  form: string;
  position: string;
  account: string;
  label: string;
  amount: string;
  currency: string;
}) {
  const higher = Number(w.amount) > 0;
  const en = amountWords(w.amount, w.currency, 'en');
  const vi = amountWords(w.amount, w.currency, 'vi');
  return {
    local: `${w.form} không tính tài khoản ${accountWords(
      w.account,
      w.label
    )}, ${vi} trong kỳ, nên lợi nhuận ${
      higher ? 'cao' : 'thấp'
    } hơn ${vi} so với doanh thu trừ chi phí trên sổ, và không khớp với vốn chủ sở hữu trên ${
      w.position
    }. Hãy phân bổ hoặc kết chuyển tài khoản ${
      w.account
    } trước khi dựa vào số lợi nhuận.`,
    en: `${w.form} leaves out ${accountWords(
      w.account,
      w.label
    )}, ${en} in this period, so its profit is ${en} ${
      higher ? 'higher' : 'lower'
    } than the books' income less expenses, and won't agree with the equity on ${
      w.position
    }. Allocate or close ${w.account} before relying on the profit.`,
  };
}

export function positionWarningWords(w: {
  form: string;
  account: string;
  label: string;
  amount: string;
  currency: string;
  date: string;
}) {
  return {
    local: `${w.form} không tính tài khoản ${accountWords(
      w.account,
      w.label
    )}, số dư ${amountWords(w.amount, w.currency, 'vi')} tại ngày ${vnDate(
      w.date
    )}, nên các chỉ tiêu tổng không bao gồm số này. Hãy kết chuyển hoặc xử lý số dư trước khi dựa vào báo cáo.`,
    en: `${w.form} leaves out ${accountWords(
      w.account,
      w.label
    )}, a balance of ${amountWords(w.amount, w.currency, 'en')} at ${
      w.date
    }, so its totals don't include it. Clear or transfer it before relying on the statement.`,
  };
}

/** Null when no Vietnamese pair applies to the company at toDate. */
export async function statementCompleteness(
  ctx: Ctx,
  fromDate: string,
  toDate: string
): Promise<StatementCompleteness | null> {
  const { fyo } = ctx;
  if ((await fyo.getValue('AccountingSettings', 'country')) !== 'Vietnam')
    return null;
  let pair: typeof PAIRS[number] | null = null;
  for (const p of PAIRS) {
    const a = findForm(p.profit);
    const b = findForm(p.position);
    if (
      a &&
      b &&
      (await formApplies(fyo, a, { asOf: toDate })) &&
      (await formApplies(fyo, b, { asOf: toDate }))
    ) {
      pair = p;
      break;
    }
  }
  if (!pair) return null;

  const currency = companyCurrency(fyo);
  const labels = await accountLabels(fyo);
  const numbers = new Map(
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name', 'accountNumber'],
      })) as { name: string; accountNumber: string | null }[]
    ).map((a) => [String(a.name), (a.accountNumber as string) || null])
  );
  const shown = (account: string) => numbers.get(account) ?? account;

  const warnings: StatementWarning[] = [];
  const unread: StatementCompleteness['unread'] = [];
  const read = async (args: {
    form: string;
    fromDate?: string;
    toDate?: string;
    asOf?: string;
  }) => {
    try {
      const r = await readStatutoryForm(ctx, args);
      return r.table ? null : r.out;
    } catch (e) {
      if (!(e instanceof AgentToolError)) throw e;
      const details = (e.details ?? {}) as { reason?: string };
      unread.push({
        form: args.form,
        reason: details.reason ?? e.code,
        message: e.message,
      });
      return null;
    }
  };

  const profit = await read({ form: pair.profit, fromDate, toDate });
  for (const l of profit?.leftOut ?? []) {
    if (l.column !== 'current') continue;
    const account = shown(l.account);
    const label = labelOf(labels, l.account);
    warnings.push({
      form: pair.profit,
      account,
      accountNumber: numbers.get(l.account) ?? null,
      label,
      amount: l.balance,
      // A debit left out (611, a cost) leaves the profit that much higher.
      profitEffect: l.balance,
      words: profitWarningWords({
        form: pair.profit,
        position: pair.position,
        account,
        label,
        amount: l.balance,
        currency,
      }),
    });
  }
  const position = await read({ form: pair.position, asOf: toDate });
  for (const l of position?.leftOut ?? []) {
    if (l.column !== 'current') continue;
    const account = shown(l.account);
    const label = labelOf(labels, l.account);
    warnings.push({
      form: pair.position,
      account,
      accountNumber: numbers.get(l.account) ?? null,
      label,
      amount: l.balance,
      words: positionWarningWords({
        form: pair.position,
        account,
        label,
        amount: l.balance,
        currency,
        date: toDate,
      }),
    });
  }
  return {
    forms: [
      { form: pair.profit, fromDate, toDate },
      { form: pair.position, asOf: toDate },
    ],
    complete: warnings.length === 0 && unread.length === 0,
    warnings,
    ...(unread.length ? { unread } : {}),
  };
}
