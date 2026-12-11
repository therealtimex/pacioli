/**
 * Pacioli (#74 C1, tools r151): ensureCardClearingAccounts per chart, the
 * "Card" payment method, made on first use only.
 *
 * Per chart: nothing at setup; made once, used again on a second call;
 * the accounts' places and types; a second processor's own account.
 * Circular 99: 113 becomes the group 1131 sits under; a 113 typed Bank, or
 * a 1131 already there, is used; a 113 with postings of its own is refused.
 * A closed account is refused in words, and a refusal makes nothing.
 * Synthetic companies only (shared rule 9). Run at HCM and LA.
 */
import test from 'tape';
import type { Fyo } from 'fyo';
import { ModelNameEnum } from 'models/types';
import setupInstance from 'setup/setupInstance';
import { getTestFyo } from 'tests/helpers';
import { NewCompanyOptions, resolveSetupWizardOptions } from 'server/core';
import {
  CardClearingError,
  ensureCardClearingAccounts,
} from 'models/cardClearing/accounts';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { invokeAgentTool } from 'agent-tools/invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const opened: Fyo[] = [];

async function company(
  country: string,
  organizationType?: string
): Promise<Fyo> {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Thẻ Mẫu ${country} ${organizationType ?? ''} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    ...(organizationType ? { organizationType } : {}),
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as NewCompanyOptions);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const account = async (fyo: Fyo, name: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: [
        'name',
        'accountNumber',
        'parentAccount',
        'isGroup',
        'rootType',
        'accountType',
      ],
      filters: { name },
    })) as Any[]
  ).map((r) => ({
    name: r.name,
    number: r.accountNumber || null,
    parent: r.parentAccount,
    group: !!r.isGroup,
    root: r.rootType,
    type: r.accountType || null,
  }))[0] ?? null;

const methods = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.PaymentMethod, {
      fields: ['name', 'type', 'account'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map((m) => [m.name, m.type, m.account]);

const accountCount = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw(ModelNameEnum.Account, { fields: ['name'] })).length;

async function refusal(p: Promise<unknown>): Promise<Any> {
  try {
    await p;
  } catch (e) {
    const x = e as Any;
    return {
      isCardError: e instanceof CardClearingError,
      code: x.code,
      account: x.account ?? null,
      message: String(x.message),
    };
  }
  return null;
}

/** A posted journal entry on two accounts (by name), for `amount`. */
async function journal(fyo: Fyo, debit: string, credit: string) {
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: '2026-03-02',
    userRemark: 'synthetic',
    accounts: [
      { account: debit, debit: fyo.pesa(1000), credit: fyo.pesa(0) },
      { account: credit, debit: fyo.pesa(0), credit: fyo.pesa(1000) },
    ],
  });
  await je.sync();
  await je.submit();
}

const byNumber = async (fyo: Fyo, n: string) =>
  (
    (await fyo.db.getAllRaw(ModelNameEnum.Account, {
      fields: ['name'],
      filters: { accountNumber: n },
    })) as { name: string }[]
  )[0]?.name ?? null;

const CASES: {
  label: string;
  country: string;
  type?: string;
  chart: string;
  clearing: { name: string; parentNumberOrName: string };
  fees: { name: string; created: boolean };
}[] = [
  {
    label: 'VN Circular 133',
    country: 'Vietnam',
    type: 'tt133',
    chart: 'vn-tt133',
    clearing: {
      name: '1128 - Tiền thẻ đang chuyển',
      parentNumberOrName: '112',
    },
    fees: { name: '6421 - Chi phí bán hàng', created: false },
  },
  {
    label: 'VN micro (Circular 133 ledger)',
    country: 'Vietnam',
    type: 'micro',
    chart: 'vn-tt133',
    clearing: {
      name: '1128 - Tiền thẻ đang chuyển',
      parentNumberOrName: '112',
    },
    fees: { name: '6421 - Chi phí bán hàng', created: false },
  },
  {
    label: 'VN household (Circular 133 ledger)',
    country: 'Vietnam',
    type: 'household',
    chart: 'vn-tt133',
    clearing: {
      name: '1128 - Tiền thẻ đang chuyển',
      parentNumberOrName: '112',
    },
    fees: { name: '6421 - Chi phí bán hàng', created: false },
  },
  {
    label: 'VN Circular 99',
    country: 'Vietnam',
    type: 'tt99',
    chart: 'vn-tt99',
    clearing: {
      name: '1131 - Tiền thẻ đang chuyển',
      parentNumberOrName: '113',
    },
    fees: { name: '6417 - Chi phí dịch vụ mua ngoài', created: false },
  },
  {
    label: 'US standard (C corporation)',
    country: 'United States',
    type: 'c-corp',
    chart: 'standard',
    clearing: { name: 'Card Clearing', parentNumberOrName: 'Bank Accounts' },
    fees: { name: 'Merchant Fees', created: true },
  },
  {
    label: 'US nonprofit',
    country: 'United States',
    type: 'nonprofit',
    chart: 'us-nonprofit',
    clearing: { name: '1030 - Card clearing', parentNumberOrName: '1000' },
    fees: { name: '6210 - Merchant fees', created: true },
  },
  {
    label: 'India',
    country: 'India',
    chart: 'standard',
    clearing: { name: 'Card Clearing', parentNumberOrName: 'Bank Accounts' },
    fees: { name: 'Merchant Fees', created: true },
  },
  {
    label: 'generic (the Standard chart)',
    country: 'Kenya',
    chart: 'standard',
    clearing: { name: 'Card Clearing', parentNumberOrName: 'Bank Accounts' },
    fees: { name: 'Merchant Fees', created: true },
  },
];

for (const c of CASES)
  test(`${c.label}: nothing at setup; made once, used again; the Card method on the clearing account`, async (t) => {
    const fyo = await company(c.country, c.type);
    const atSetup = await accountCount(fyo);
    t.deepEqual(
      [
        await account(fyo, c.clearing.name),
        c.fees.created ? await account(fyo, c.fees.name) : null,
        (await methods(fyo)).map((m) => m[0]),
      ],
      [null, null, ['Bank', 'Cash', 'Transfer']],
      'a fresh company: no clearing account, no fee account made, no Card method'
    );

    const first = await ensureCardClearingAccounts(fyo);
    const parentName =
      (await byNumber(fyo, c.clearing.parentNumberOrName)) ??
      c.clearing.parentNumberOrName;
    t.deepEqual(
      [
        first.chart,
        first.clearing.name,
        first.clearing.created,
        first.fees.name,
        first.fees.created,
        first.method,
      ],
      [
        c.chart,
        c.clearing.name,
        true,
        c.fees.name,
        c.fees.created,
        {
          name: 'Card',
          account: c.clearing.name,
          created: true,
          onClearing: true,
        },
      ],
      'the first call makes them'
    );
    const made = await account(fyo, c.clearing.name);
    t.deepEqual(
      [made?.parent, made?.group, made?.root, made?.type],
      [parentName, false, 'Asset', 'Bank'],
      `the clearing account: a leaf under ${parentName}, Asset, type Bank`
    );
    const fee = await account(fyo, c.fees.name);
    t.deepEqual(
      [fee?.group, fee?.root],
      [false, 'Expense'],
      'the fee account: an Expense leaf'
    );
    t.deepEqual(
      (await methods(fyo)).find((m) => m[0] === 'Card'),
      ['Card', 'Bank', c.clearing.name],
      'the Card method: type Bank, on the clearing account'
    );

    const count = await accountCount(fyo);
    const again = await ensureCardClearingAccounts(fyo);
    t.deepEqual(
      [
        again.clearing,
        again.fees.created,
        again.method.created,
        again.method.onClearing,
        await accountCount(fyo),
        (await methods(fyo)).filter((m) => m[0] === 'Card').length,
      ],
      [
        {
          name: c.clearing.name,
          accountNumber: first.clearing.accountNumber,
          created: false,
        },
        false,
        false,
        true,
        count,
        1,
      ],
      'the second call makes nothing: the same accounts and method, used again'
    );
    t.equal(
      count - atSetup,
      c.fees.created ? 2 : 1,
      'only the planned accounts were added'
    );
    t.end();
  });

test('a second processor: its own clearing account, the same fee account', async (t) => {
  const vn = await company('Vietnam', 'tt133');
  const us = await company('United States', 'c-corp');
  await ensureCardClearingAccounts(vn);
  await ensureCardClearingAccounts(us);
  const b = 'Card (Processor B)';
  const vnB = await ensureCardClearingAccounts(vn, b);
  const usB = await ensureCardClearingAccounts(us, b);
  t.deepEqual(
    [
      vnB.clearing.name,
      vnB.clearing.accountNumber,
      vnB.fees.name,
      vnB.method,
      usB.clearing.name,
      usB.fees.created,
    ],
    [
      '1128-02 - Tiền thẻ đang chuyển: Processor B',
      '1128-02',
      '6421 - Chi phí bán hàng',
      {
        name: b,
        account: '1128-02 - Tiền thẻ đang chuyển: Processor B',
        created: true,
        onClearing: true,
      },
      'Card Clearing: Processor B',
      false,
    ],
    'VN: 1128-02 under 112; Standard: "Card Clearing: Processor B" (agent r205: no brackets in brackets); the fee account shared'
  );
  const vnB2 = await ensureCardClearingAccounts(vn, b);
  t.deepEqual(
    [vnB2.clearing.created, vnB2.clearing.name, vnB2.method.created],
    [false, '1128-02 - Tiền thẻ đang chuyển: Processor B', false],
    'asked again: used, not 1128-03'
  );
  t.deepEqual(
    [
      (await refusal(ensureCardClearingAccounts(vn, '  ')))?.code,
      (await refusal(ensureCardClearingAccounts(vn, 'x'.repeat(61))))?.code,
    ],
    ['BAD_METHOD', 'BAD_METHOD'],
    'a blank or overlong method name: refused'
  );
  t.end();
});

test('Circular 99: 113 becomes the group 1131 sits under; 113 keeps its own type', async (t) => {
  const fyo = await company('Vietnam', 'tt99');
  const before113 = await account(fyo, (await byNumber(fyo, '113'))!);
  const r = await ensureCardClearingAccounts(fyo);
  const after113 = await account(fyo, (await byNumber(fyo, '113'))!);
  t.deepEqual(
    [
      before113?.group,
      before113?.type,
      r.clearing.parentMadeGroup,
      after113?.group,
      after113?.type,
    ],
    [false, null, after113?.name, true, null],
    '113: a leaf with no type before; a group after, its type unchanged'
  );
  t.end();
});

test('Circular 99: a 113 the owner typed Bank is used; a 1131 already there is used', async (t) => {
  const typed = await company('Vietnam', 'tt99');
  const name113 = (await byNumber(typed, '113'))!;
  const d = await typed.doc.getDoc(ModelNameEnum.Account, name113);
  await d.setAndSync('accountType', 'Bank');
  const count = await accountCount(typed);
  const r = await ensureCardClearingAccounts(typed);
  t.deepEqual(
    [r.clearing, r.method.account, await accountCount(typed)],
    [{ name: name113, accountNumber: '113', created: false }, name113, count],
    '113 typed Bank: it is the clearing account; no 1131 is made'
  );

  const own = await company('Vietnam', 'tt99');
  const sub = await createSubAccount(own, {
    parent: '113',
    code: '1131',
    name: 'Thẻ của tôi',
  });
  const subDoc = await own.doc.getDoc(ModelNameEnum.Account, sub.name);
  await subDoc.setAndSync('accountType', 'Bank');
  const r2 = await ensureCardClearingAccounts(own);
  t.deepEqual(
    [r2.clearing, r2.method.account],
    [
      { name: '1131 - Thẻ của tôi', accountNumber: '1131', created: false },
      sub.name,
    ],
    'a 1131 the owner made (another name): used by its number, not duplicated'
  );
  t.end();
});

// tools r151b (verify2 r151 S3-1): a second processor when Circular 99's
// 113 is itself Card's clearing account (typed Bank by the owner).
test('Circular 99, 113 typed Bank and Card on it: a second processor is refused; 113 stays a leaf and Card stays on it', async (t) => {
  for (const posted of [false, true]) {
    const fyo = await company('Vietnam', 'tt99');
    const n113 = (await byNumber(fyo, '113'))!;
    const d = await fyo.doc.getDoc(ModelNameEnum.Account, n113);
    await d.setAndSync('accountType', 'Bank');
    const card = await ensureCardClearingAccounts(fyo);
    if (posted) await journal(fyo, n113, (await byNumber(fyo, '1111'))!);
    const count = await accountCount(fyo);
    const b = await refusal(
      ensureCardClearingAccounts(fyo, 'Card (Processor B)')
    );
    t.deepEqual(
      [
        card.clearing.name,
        b?.isCardError,
        b?.code,
        b?.account,
        /is kept as one account of type Bank/.test(b?.message ?? ''),
        /Give .* the type Bank/.test(b?.message ?? ''),
        /Nothing was made\.$/.test(b?.message ?? ''),
        (await account(fyo, n113))?.group,
        (await methods(fyo)).find((m) => m[0] === 'Card')?.[2],
        (await methods(fyo)).some((m) => m[0] === 'Card (Processor B)'),
        await accountCount(fyo),
      ],
      [
        n113,
        true,
        'PARENT_IS_CLEARING',
        n113,
        true,
        false,
        true,
        false,
        n113,
        false,
        count,
      ],
      `${
        posted ? 'with' : 'without'
      } postings on 113: PARENT_IS_CLEARING in words; nothing made, 113 a leaf, Card on 113`
    );
  }

  // An untyped 113 with postings: Card is told it may type 113 Bank; a
  // second processor isn't (that would only bring the refusal above).
  const fyo = await company('Vietnam', 'tt99');
  await journal(
    fyo,
    (await byNumber(fyo, '113'))!,
    (await byNumber(fyo, '1111'))!
  );
  const c = await refusal(ensureCardClearingAccounts(fyo));
  const p = await refusal(
    ensureCardClearingAccounts(fyo, 'Card (Processor B)')
  );
  t.deepEqual(
    [
      [c?.code, /Give .* the type Bank/.test(c?.message ?? '')],
      [
        p?.code,
        /Give .* the type Bank/.test(p?.message ?? ''),
        /Ask your accountant where these card takings should go\./.test(
          p?.message ?? ''
        ),
      ],
    ],
    [
      ['PARENT_HAS_POSTINGS', true],
      ['PARENT_HAS_POSTINGS', false, true],
    ],
    'an untyped 113 with postings: Card may type it Bank; a second processor is sent to the accountant'
  );
  t.end();
});

test('refusals in words, and a refusal makes nothing', async (t) => {
  // 113 with postings of its own can't hold 1131.
  const posted = await company('Vietnam', 'tt99');
  await journal(
    posted,
    (await byNumber(posted, '113'))!,
    (await byNumber(posted, '1111'))!
  );
  const count = await accountCount(posted);
  const p = await refusal(ensureCardClearingAccounts(posted));
  t.deepEqual(
    [
      p?.isCardError,
      p?.code,
      p?.account,
      /postings of its own/.test(p?.message ?? ''),
      /Nothing was made\.$/.test(p?.message ?? ''),
      /Q-\d/.test(p?.message ?? ''),
      await accountCount(posted),
      (await methods(posted)).map((m) => m[0]),
    ],
    [
      true,
      'PARENT_HAS_POSTINGS',
      await byNumber(posted, '113'),
      true,
      true,
      false,
      count,
      ['Bank', 'Cash', 'Transfer'],
    ],
    '113 with postings: refused, nothing made, no question id in the words'
  );

  // A closed (disabled) clearing account.
  const vn = await company('Vietnam', 'tt133');
  const r = await ensureCardClearingAccounts(vn);
  const doc = await vn.doc.getDoc(ModelNameEnum.Account, r.clearing.name);
  await doc.setAndSync('disabled', true);
  const c = await refusal(ensureCardClearingAccounts(vn));
  t.deepEqual(
    [c?.code, c?.account, /is closed \(disabled\)/.test(c?.message ?? '')],
    ['ACCOUNT_CLOSED', r.clearing.name, true],
    'a closed clearing account: refused, named'
  );

  // A closed parent: nothing is made under it.
  const us = await company('United States', 'c-corp');
  const bankGroup = await us.doc.getDoc(ModelNameEnum.Account, 'Bank Accounts');
  await us.db.update(ModelNameEnum.Account, {
    name: bankGroup.name as string,
    disabled: true,
  });
  const usCount = await accountCount(us);
  const g = await refusal(ensureCardClearingAccounts(us));
  t.deepEqual(
    [g?.code, g?.account, await accountCount(us)],
    ['ACCOUNT_CLOSED', 'Bank Accounts', usCount],
    'a closed parent (Bank Accounts): refused, nothing made'
  );

  // An account with the planned name that can't hold card takings.
  const other = await company('Kenya');
  await other.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Card Clearing',
      parentAccount: 'Indirect Expenses',
      rootType: 'Expense',
      isGroup: false,
    })
    .sync();
  const n = await refusal(ensureCardClearingAccounts(other));
  t.deepEqual(
    [n?.code, n?.account, (await methods(other)).map((m) => m[0])],
    ['NOT_A_CLEARING_ACCOUNT', 'Card Clearing', ['Bank', 'Cash', 'Transfer']],
    '"Card Clearing" as an expense: refused, not used, no method made'
  );

  // A refusal after the clearing account was made: one transaction, so
  // nothing stays (a "Merchant Fees" the owner made as an asset).
  const late = await company('Kenya');
  await late.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Merchant Fees',
      parentAccount: 'Bank Accounts',
      rootType: 'Asset',
      isGroup: false,
    })
    .sync();
  const lateCount = await accountCount(late);
  const l = await refusal(ensureCardClearingAccounts(late));
  t.deepEqual(
    [
      l?.code,
      l?.account,
      await account(late, 'Card Clearing'),
      await accountCount(late),
      (await methods(late)).map((m) => m[0]),
    ],
    [
      'NOT_A_FEE_ACCOUNT',
      'Merchant Fees',
      null,
      lateCount,
      ['Bank', 'Cash', 'Transfer'],
    ],
    'the fee account refused after the clearing account was made: rolled back, nothing stays'
  );

  // A chart with no place for it.
  const fr = await company('France');
  const f = await refusal(ensureCardClearingAccounts(fr));
  t.deepEqual(
    [f?.code, /Nothing was made\.$/.test(f?.message ?? '')],
    ['CHART_UNKNOWN', true],
    'a chart without Bank Accounts and Indirect Expenses (France): refused'
  );
  t.end();
});

test('a Card method that is already there is left as it is', async (t) => {
  const fyo = await company('United States', 'c-corp');
  const bank = (await methods(fyo)).find((m) => m[0] === 'Bank')![2];
  await fyo.doc
    .getNewDoc(ModelNameEnum.PaymentMethod, {
      name: 'Card',
      type: 'Bank',
      account: bank,
    })
    .sync();
  const r = await ensureCardClearingAccounts(fyo);
  t.deepEqual(
    [r.clearing.created, r.method],
    [true, { name: 'Card', account: bank, created: false, onClearing: false }],
    'the accounts are made; the method keeps its account (re-pointing it is the switch’s)'
  );
  t.end();
});

// tools r151b (core-dev-2's reading S3): the nonprofit's 6210 "Merchant
// fees" is on Form 990 Part IX line 24e, not left for the preparer.
test('US nonprofit with card clearing on: Form 990 Part IX puts 6210 on 24e (management); nothing unmapped', async (t) => {
  const fyo = await company('United States', 'nonprofit');
  const r = await ensureCardClearingAccounts(fyo);
  await journal(fyo, r.fees.name, r.clearing.name);
  const out = (
    await invokeAgentTool(fyo, 'get_form_990_summary', {
      fiscalYear: '2026',
      firstTaxYear: '2026',
    })
  ).result as Any;
  const line = (l: string) =>
    (out.partIX.lines as Any[]).find((x) => x.line === l);
  t.deepEqual(
    [
      r.fees.accountNumber,
      out.partIX.unmappedToLine,
      [line('24e')?.total, line('24e')?.management],
      line('11g')?.total,
      out.partIX.check.ties,
    ],
    ['6210', [], ['1000.00', '1000.00'], '0.00', true],
    '6210 on 24e in the management column; unmappedToLine empty; not on 11g; the check ties'
  );
  t.end();
});

test('agent r205 (Product/UX r157 S4): an account made before with brackets in brackets is found and kept; any other method name follows the label', async (t) => {
  const us = await company('United States', 'c-corp');
  await ensureCardClearingAccounts(us);
  const parent = (await us.getValue(
    'Account',
    'Card Clearing',
    'parentAccount'
  )) as string;
  await us.doc
    .getNewDoc('Account', {
      name: 'Card Clearing (Card (Processor B))',
      parentAccount: parent,
      rootType: 'Asset',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  const old = await ensureCardClearingAccounts(us, 'Card (Processor B)');
  t.deepEqual(
    [
      old.clearing.name,
      old.clearing.created,
      await us.db.exists('Account', 'Card Clearing: Processor B'),
    ],
    ['Card Clearing (Card (Processor B))', false, false],
    'Standard chart: the old name is used, not renamed, and no second account is made'
  );
  const visa = await ensureCardClearingAccounts(us, 'Visa');
  t.deepEqual(
    [visa.clearing.name, visa.clearing.created],
    ['Card Clearing: Visa', true],
    'a method not named "Card (…)": "Card Clearing: Visa"'
  );

  const vn = await company('Vietnam', 'tt133');
  const first = await ensureCardClearingAccounts(vn);
  await vn.doc
    .getNewDoc('Account', {
      name: '1128-02 - Tiền thẻ đang chuyển (Card (Processor B))',
      accountNumber: '1128-02',
      parentAccount: (await vn.getValue(
        'Account',
        first.clearing.name,
        'parentAccount'
      )) as string,
      rootType: 'Asset',
      accountType: 'Bank',
      isGroup: false,
    })
    .sync();
  const vnOld = await ensureCardClearingAccounts(vn, 'Card (Processor B)');
  t.deepEqual(
    [vnOld.clearing.name, vnOld.clearing.accountNumber, vnOld.clearing.created],
    ['1128-02 - Tiền thẻ đang chuyển (Card (Processor B))', '1128-02', false],
    'numbered chart: the old 1128-02 is used as it is named, not 1128-03'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
