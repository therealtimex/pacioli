/**
 * Issue 419: the Vietnamese statements read accounts by their number. In a
 * file from another program accounts can have a balance and no number, so no
 * line can have them: the notes show 0 and tie. Said the same way for each of
 * these statements, on the page, in the tool and on paper.
 */
import type { ToolContext } from '../types';

export interface WithoutNumber {
  account: string;
  label?: string;
}

/** The balance sheets and the notes; a period's statement has other checks. */
export const readsByNumber = (form: string) => /^VN-B(01|09)/.test(form);

/** Accounts with a balance at a column's end that have no number, by name. */
export function withoutNumber(
  ctx: ToolContext,
  rows: {
    account: string;
    label?: string;
    accountNumber: string | null;
    closingDebit: string;
    closingCredit: string;
  }[]
): WithoutNumber[] {
  const out = new Map<string, WithoutNumber>();
  for (const r of rows)
    if (
      !r.accountNumber &&
      !ctx.fyo.pesa(r.closingDebit).sub(r.closingCredit).isZero()
    )
      out.set(r.account, {
        account: r.account,
        ...(r.label ? { label: r.label } : {}),
      });
  return [...out.values()].sort((a, b) => a.account.localeCompare(b.account));
}

/** On the printed page, in the form's own language. */
export const withoutNumberNote = (accounts: WithoutNumber[]) =>
  `Có ${
    accounts.length
  } tài khoản có số dư nhưng không có số hiệu, nên báo cáo này không có số liệu của các tài khoản đó: ${accounts
    .map((a) => a.label ?? a.account)
    .join(', ')}.`;
