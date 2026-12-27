/**
 * Issue 245: a payment whose write-off posts onto a cash, bank, receivable or
 * payable account, so that cash, or what is owed, is wrong by the amount.
 * No tool sets such a write-off account any more; an older company file can
 * have one. Read live beside the draft and its approval, for display only:
 * not in what is signed, never a refusal.
 */
import type { Fyo } from 'fyo';
import { writeOffCashSide } from 'models/baseModels/Payment/writeOff';
import { ModelNameEnum } from 'models/types';
import { moneyToString } from './money';
import type { WriteOffOntoView } from './viewTypes';

const KINDS: Record<string, WriteOffOntoView['kind'] | undefined> = {
  Cash: 'cash',
  Bank: 'cash',
  Receivable: 'receivable',
  Payable: 'payable',
};

const EFFECT: Record<WriteOffOntoView['kind'], (way: string) => string> = {
  cash: (way) => `the books would show that much ${way} money than there is`,
  receivable: (way) =>
    `others would seem to owe the company that much ${way} than they do`,
  payable: (way) =>
    `the company would seem to owe others that much ${way} than it does`,
};

const noteOf = (v: Omit<WriteOffOntoView, 'note'>) =>
  `${v.amount} is written off onto ${v.account}, so ${EFFECT[v.kind](
    v.tooHigh ? 'more' : 'less'
  )}. Ask the Human which expense or income account their accountant names, set it with update_accounting_settings { writeOffAccount }, then request the approval again. Every other payment with a write-off that waits for approval must be asked for again then too.`;

interface Asked {
  schemaName: string;
  name: string;
  action?: string;
  status?: string;
}

/** Of these, the unposted payments that write off onto such an account. */
async function writeOffsOnto(fyo: Fyo, asked: Asked[]) {
  const names = asked
    .filter(
      ({ schemaName, action, status }) =>
        schemaName === ModelNameEnum.Payment &&
        (!action || action === 'submit') &&
        status !== 'rejected' &&
        status !== 'superseded'
    )
    .map((d) => d.name);
  const account = String(fyo.singles.AccountingSettings?.writeOffAccount ?? '');
  if (!names.length || !account) return [];
  const [row] = await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['accountType'],
    filters: { name: account },
  });
  const kind = KINDS[String(row?.accountType ?? '')];
  if (!kind) return [];
  const payments = await fyo.db.getAllRaw(ModelNameEnum.Payment, {
    fields: ['name', 'paymentType', 'account', 'paymentAccount', 'writeoff'],
    filters: { name: ['in', names], submitted: false, cancelled: false },
  });
  const byName = new Map(payments.map((p) => [String(p.name), p]));
  const found = [];
  for (const name of names) {
    const p = byName.get(name) as Record<string, string> | undefined;
    const amount = fyo.pesa(String(p?.writeoff ?? 0));
    if (!p || !amount.isPositive()) continue;
    // The side posting takes: money received debits the account.
    const debit = (await writeOffCashSide(fyo, p)) === 'paymentAccount';
    const view = {
      account,
      kind,
      amount: moneyToString(amount),
      tooHigh: kind === 'payable' ? !debit : debit,
    };
    const writeOffOnto: WriteOffOntoView = { ...view, note: noteOf(view) };
    found.push({
      schemaName: ModelNameEnum.Payment as string,
      name,
      writeOffOnto,
    });
  }
  return found;
}

/** Beside one draft or its approval. */
export async function withWriteOffOnto(
  fyo: Fyo,
  doc: Asked
): Promise<{ writeOffOnto?: WriteOffOntoView }> {
  const [found] = await writeOffsOnto(fyo, [doc]);
  return found ? { writeOffOnto: found.writeOffOnto } : {};
}

/** Beside a batch of approvals, until it is decided. */
export async function batchWriteOffsOnto(
  fyo: Fyo,
  items: { schemaName: string; name: string }[],
  status?: string
) {
  if (status !== 'pending') return {};
  const found = await writeOffsOnto(
    fyo,
    items.map(({ schemaName, name }) => ({ schemaName, name }))
  );
  return found.length ? { writeOffsOnto: found } : {};
}
