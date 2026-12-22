/**
 * Spike 05 / WP1.4 (Spike 04 risk 8): a payment drafted from a bank line with
 * no party account uses the party's own account, checked against its role,
 * also for a movement against the role (money out to a customer, in from a
 * supplier), which upstream's defaults turned into "To Account and From
 * Account can't be the same". Synthetic company and figures (rule 9).
 */
import { Payment } from 'models/baseModels/Payment/Payment';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import test, { Test } from 'tape';
import { getTestFyo, getTestSetupWizardOptions } from 'tests/helpers';
import {
  createDraftFromBankLine,
  getBankLine,
  importBankLines,
} from '../bankStatement';

const fyo = getTestFyo();
let bank = '';
let expense = '';
const L: string[] = [];
type Row = Record<string, unknown>;

async function rows(name: string) {
  return (
    (await fyo.db.getAllRaw(ModelNameEnum.AccountingLedgerEntry, {
      fields: ['account', 'debit', 'credit'],
      filters: { referenceName: name, reverted: false },
    })) as Row[]
  )
    .map((r) => {
      const d = fyo.pesa(r.debit as string);
      return `${String(r.account)} ${d.isZero() ? 'Cr' : 'Dr'} ${(d.isZero()
        ? fyo.pesa(r.credit as string)
        : d
      ).round(0)}`;
    })
    .sort();
}

async function refused(
  t: Test,
  run: () => Promise<unknown>,
  code: string,
  msg: string
) {
  try {
    await run();
    t.fail(`${msg}: not refused`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `${msg}: ${code}`);
  }
}

async function post(name: string) {
  const doc = (await fyo.doc.getDoc(ModelNameEnum.Payment, name, {
    skipDocumentCache: true,
  })) as Payment;
  await doc.submit();
  return doc;
}

test('setup: a bank statement with money in and out', async (t) => {
  await setupInstance(
    ':memory:',
    {
      ...getTestSetupWizardOptions(),
      country: 'United States',
      currency: 'USD',
      chartOfAccounts: 'Standard Chart of Accounts',
      bankName: 'First Bank',
    },
    fyo
  );
  const accounts = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountType', 'rootType', 'isGroup'],
  })) as Row[];
  bank = accounts.find((a) => a.accountType === 'Bank' && !a.isGroup)!
    .name as string;
  expense = accounts.find((a) => a.rootType === 'Expense' && !a.isGroup)!
    .name as string;
  for (const [name, role] of [
    ['Cust', 'Customer'],
    ['Supp', 'Supplier'],
    ['Bothy', 'Both'],
  ]) {
    await fyo.doc.getNewDoc(ModelNameEnum.Party, { name, role }).sync();
  }

  const result = await importBankLines(fyo, {
    account: bank,
    lines: [
      {
        row: 1,
        date: '2026-06-01',
        amount: '-50',
        description: 'Refund to customer',
        reference: 'R1',
      },
      {
        row: 2,
        date: '2026-06-02',
        amount: '30',
        description: 'Refund from supplier',
        reference: 'R2',
      },
      {
        row: 3,
        date: '2026-06-03',
        amount: '-20',
        description: 'Pay both',
        reference: 'R3',
      },
      {
        row: 4,
        date: '2026-06-04',
        amount: '-10',
        description: 'Odd',
        reference: 'R4',
      },
    ],
  });
  L.push(...result.created);
  t.equal(L.length, 4, '4 lines');
});

test('money out to a customer, no party account: Debtors', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[0], {
    type: 'Payment',
    party: 'Cust',
  });
  const doc = await post(draft.name);
  t.deepEqual(
    [doc.account, doc.paymentAccount],
    [bank, 'Debtors'],
    'bank out, Debtors in'
  );
  t.deepEqual(
    await rows(draft.name),
    [`${bank} Cr 50`, 'Debtors Dr 50'].sort(),
    'Dr Debtors 50 (the customer is paid back), Cr bank 50'
  );
});

test('money in from a supplier, no party account: Creditors', async (t) => {
  const draft = await createDraftFromBankLine(fyo, L[1], {
    type: 'Payment',
    party: 'Supp',
  });
  await post(draft.name);
  t.deepEqual(
    await rows(draft.name),
    [`${bank} Dr 30`, 'Creditors Cr 30'].sort(),
    'Dr bank 30, Cr Creditors 30'
  );
});

test('a party with role Both: asked for its account (issue 271)', async (t) => {
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[2], { type: 'Payment', party: 'Bothy' }),
    'BANK_PARTY_SIDE_NEEDED',
    'a payment to a supplier or a refund to a customer'
  );
  const draft = await createDraftFromBankLine(fyo, L[2], {
    type: 'Payment',
    party: 'Bothy',
    account: 'Creditors',
  });
  await post(draft.name);
  t.deepEqual(
    await rows(draft.name),
    [`${bank} Cr 20`, 'Creditors Dr 20'].sort(),
    'money out, as a supplier: Creditors'
  );
});

test('the role is checked against the account chosen', async (t) => {
  // A customer whose stored default account is a payable one.
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, {
      name: 'Odd',
      role: 'Customer',
      defaultAccount: 'Creditors',
    })
    .sync();
  await refused(
    t,
    () => createDraftFromBankLine(fyo, L[3], { type: 'Payment', party: 'Odd' }),
    'PARTY_ROLE_MISMATCH',
    'no account given; the default Creditors does not fit a customer'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[3], {
        type: 'Payment',
        party: 'Supp',
        account: expense,
      }),
    'BANK_PARTY_ACCOUNT_INVALID',
    'an expense account as the party account'
  );
  await refused(
    t,
    () =>
      createDraftFromBankLine(fyo, L[3], { type: 'Payment', party: 'Nobody' }),
    'PARTY_NOT_FOUND',
    'an unknown party'
  );
  t.equal(
    (await getBankLine(fyo, L[3])).status,
    'Unreconciled',
    'nothing was drafted'
  );

  // An account the caller gives is taken as given, as upstream allows.
  const given = await createDraftFromBankLine(fyo, L[3], {
    type: 'Payment',
    party: 'Cust',
    account: 'Creditors',
  });
  await post(given.name);
  t.deepEqual(
    await rows(given.name),
    [`${bank} Cr 10`, 'Creditors Dr 10'].sort(),
    'a customer refund through Creditors, given by the caller'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
