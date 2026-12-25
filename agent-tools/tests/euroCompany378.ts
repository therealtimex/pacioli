/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/restrict-plus-operands */
/**
 * Issue 378: a company in USD with euro accounts, and entries on them. All
 * names and figures are made up (shared rule 9).
 */
import { finishDecision, startDecision } from '../passkeyDecisions';
import type { Device, Signing } from './passkeyDevice360';
import type { Person } from './passkeyPerson360';
import type { Company } from './rulesCompany359';
import { DAY } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
export const PAID = {
  schemaName: 'Payment',
  action: 'submit',
  paymentType: 'pay',
};
export const RECEIVED = { ...PAID, paymentType: 'receive' };
export const JE = 'JournalEntry';

export const setUp = async (c: Company) => {
  const expense = await c.leaf({ rootType: 'Expense' });
  const income = await c.leaf({ rootType: 'Income' });
  const cash = await c.leaf({ accountType: 'Cash' });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    exchangeLossAccount: expense,
    exchangeGainAccount: income,
  });
  const account = async (
    name: string,
    parentAccount: string,
    currency = 'EUR'
  ) =>
    void (await c.tool('create_account', {
      name,
      parentAccount,
      isGroup: false,
      currency,
    }));
  await account('Bank EUR', 'Bank Accounts');
  await account('Euro Loan', 'Loans (Liabilities)');
  const entry = async (...lines: Any[]) =>
    (
      await c.tool('create_draft_journal_entry', {
        date: DAY,
        entryType: 'Journal Entry',
        userRemark: 'synthetic',
        lines,
      })
    ).name as string;
  const post = async (name: string, schemaName = JE) => {
    await c.decide(await c.ask(name, schemaName));
    await c.post(name, schemaName);
    return name;
  };
  /** What the rules say of it as it is asked for. */
  const ask = async (name: string, schemaName = JE, more: Any = {}) => {
    const { approval } = await c.request(name, schemaName, more);
    return {
      id: approval.id as string,
      rules: (approval.rulesApply ?? []).map((r: Any) => r.rule as string),
      counted: approval.counted,
      amount: approval.counted?.amount ? Number(approval.counted.amount) : null,
      why: approval.counted?.why as string | undefined,
    };
  };
  const eur = (
    on: string,
    side: 'Debit' | 'Credit',
    n: number,
    rate: string
  ) => ({
    account: on,
    [`foreign${side}`]: `${n}.00`,
    exchangeRate: rate,
  });
  const usd = (on: string, side: 'debit' | 'credit', n: number | string) => ({
    account: on,
    [side]: Number(n).toFixed(2),
  });
  /** A document the owner approved, at 30: the books' rate. */
  const thirty = async () =>
    post(
      await entry(eur('Euro Loan', 'Debit', 1, '30'), usd(cash, 'credit', 30))
    );
  return {
    ...{ expense, income, cash, account, entry, post, ask, eur, usd },
    thirty,
  };
};

/** Approved on the owner's own device: one request, or a batch. */
export async function onDevice(
  owner: Person,
  device: Device,
  id: string,
  how: Partial<Signing> = {}
) {
  const { ceremony, options } = await startDecision(owner.here, {
    id,
    by: await owner.name(device),
    reason: 'synthetic',
  });
  await finishDecision(
    owner.here,
    ceremony,
    device.sign({
      challenge: Buffer.from(options.challenge, 'base64url'),
      signCount: owner.counts.get(device) ?? 0,
      ...how,
    })
  );
}
