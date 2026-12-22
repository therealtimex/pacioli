/**
 * Pacioli (lead core2-task r10 item 2): createSubAccount on a leaf makes it
 * a group with the new sub-account as its only leaf, and what named the
 * leaf names the sub-account: single settings (exchange gain and loss,
 * inventory…) and masters (items, parties, tax rows, payment methods),
 * each logged once and returned. Drafts are not touched, only listed. A
 * tax template a posted invoice uses is left. A leaf with ledger rows is
 * refused, as before.
 *
 * All names are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { groupAccountReferences } from 'models/Transactional/groupAccounts';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { VN_CHART } from 'tests/vietnam';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo: Fyo = getTestFyo();
const acc: Record<string, string> = {};
const byNumber = async (n: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber: n },
    })) as { name: string }[]
  )[0]?.name;

test('setup: a Vietnam company; settings, an item, a party, taxes and a draft naming leaves', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'Vietnam',
    companyName: 'Công ty TNHH Tài Khoản Con',
    currency: 'VND',
    chartOfAccounts: VN_CHART,
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const n of [
    '515',
    '635',
    '5113',
    '331',
    '33311',
    '6427',
    '111',
    '1111',
  ]) {
    acc[n] = await byNumber(n);
  }
  await fyo.singles.AccountingSettings!.setAndSync({
    exchangeGainAccount: acc['515'],
    exchangeLossAccount: acc['635'],
  });
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Dịch vụ Con',
      rate: 1000,
      incomeAccount: acc['5113'],
      expenseAccount: acc['6427'],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'NCC Con',
      role: 'Supplier',
      defaultAccount: acc['331'],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'KH Con',
      role: 'Customer',
      defaultAccount: await byNumber('131'),
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Thuế Con',
      details: [{ account: acc['33311'], rate: 10 }],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Thuế Đã Dùng',
      details: [{ account: acc['33311'], rate: 5 }],
    })
    .sync();
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-03-01',
  });
  await je.append('accounts', { account: acc['1111'], debit: fyo.pesa(10) });
  await je.append('accounts', { account: acc['515'], credit: fyo.pesa(10) });
  await je.sync();
  acc.draft = je.name!;
  // A sales invoice using "Thuế Đã Dùng", marked posted in the database
  // (a posted one would have ledger rows on 33311, which createSubAccount
  // refuses anyway): the template is then frozen.
  const si = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'KH Con',
    date: '2026-03-02',
  });
  await si.append('items', {
    item: 'Dịch vụ Con',
    quantity: 1,
    tax: 'Thuế Đã Dùng',
  });
  await si.sync();
  await fyo.db.update('SalesInvoice', { name: si.name!, submitted: true });
  t.ok(acc['515'] && acc['33311'], 'accounts found');
});

test('515 gets 515-01: exchange gain moves; the draft is listed, not touched', async (t) => {
  const logged: string[] = [];
  const info = console.info;
  console.info = (m: string) => logged.push(String(m));
  let out: Any;
  try {
    out = await createSubAccount(fyo, {
      parent: '515',
      code: '515-01',
      name: 'Lãi tỷ giá con',
    });
  } finally {
    console.info = info;
  }
  t.equal(out.parentMadeGroup, true, '515 is a group now');
  t.deepEqual(
    out.repointed.moved.map((r: Any) => [r.schemaName, r.fieldname, r.account]),
    [['AccountingSettings', 'exchangeGainAccount', '515-01 - Lãi tỷ giá con']],
    'moved: exchangeGainAccount'
  );
  t.equal(
    fyo.singles.AccountingSettings?.exchangeGainAccount,
    '515-01 - Lãi tỷ giá con',
    'the setting reads the sub-account'
  );
  t.deepEqual(
    out.repointed.drafts,
    [
      {
        schemaName: 'JournalEntry',
        name: acc.draft,
        fieldname: 'accounts.account',
      },
    ],
    'the draft journal entry is listed'
  );
  const line = (
    (await fyo.db.getAllRaw('JournalEntryAccount', {
      fields: ['account', 'credit'],
      filters: { parent: acc.draft },
    })) as Any[]
  ).filter((l) => Number(l.credit) > 0);
  t.deepEqual(
    line.map((l) => l.account),
    [acc['515']],
    'and not touched (it still names 515, refused at submit)'
  );
  t.equal(
    logged.filter((m) =>
      /515 .* became a group: AccountingSettings exchangeGainAccount → 515-01/.test(
        m
      )
    ).length,
    1,
    `logged once: ${logged.join(' | ')}`
  );
});

test('masters: the item, the party and an unused tax template move; a used template is kept', async (t) => {
  const item = (await createSubAccount(fyo, {
    parent: '5113',
    code: '5113-01',
    name: 'Doanh thu dịch vụ con',
  })) as Any;
  t.deepEqual(
    item.repointed.moved.map((r: Any) => [r.schemaName, r.name, r.fieldname]),
    [['Item', 'Dịch vụ Con', 'incomeAccount']],
    'the item'
  );
  t.equal(
    (await fyo.doc.getDoc('Item', 'Dịch vụ Con')).incomeAccount,
    '5113-01 - Doanh thu dịch vụ con',
    'reads the sub-account'
  );
  const party = (await createSubAccount(fyo, {
    parent: '331',
    code: '331-01',
    name: 'Phải trả con',
  })) as Any;
  t.deepEqual(
    party.repointed.moved.map((r: Any) => [r.schemaName, r.name, r.fieldname]),
    [['Party', 'NCC Con', 'defaultAccount']],
    'the party'
  );
  const tax = (await createSubAccount(fyo, {
    parent: '33311',
    code: '33311-01',
    name: 'Thuế GTGT đầu ra con',
  })) as Any;
  t.deepEqual(
    [
      tax.repointed.moved.map((r: Any) => [r.schemaName, r.name]),
      tax.repointed.kept.map((r: Any) => [r.schemaName, r.name]),
    ],
    [
      [
        ['Tax', 'VAT-10-OUT'],
        ['Tax', 'VAT-8-OUT'],
        ['Tax', 'VAT-5-OUT'],
        ['Tax', 'VAT-0-OUT'],
        ['Tax', 'VAT-KCT-OUT'],
        ['Tax', 'VAT-KKKNT-OUT'],
        ['Tax', 'Thuế Con'],
      ],
      [['Tax', 'Thuế Đã Dùng']],
    ],
    "the unused templates move (the pack's VAT-*-OUT too: they name 33311); the one a posted invoice uses is kept"
  );
  t.deepEqual(
    (await groupAccountReferences(fyo)).map((r) => [r.schemaName, r.name]),
    [['Tax', 'Thuế Đã Dùng']],
    'groupAccountReferences: only the kept template still names a group'
  );
});

test('a leaf with ledger rows is still refused; nothing moves', async (t) => {
  const je = fyo.doc.getNewDoc('JournalEntry', {
    entryType: 'Journal Entry',
    date: '2026-03-03',
  });
  await je.append('accounts', { account: acc['1111'], debit: fyo.pesa(5) });
  await je.append('accounts', { account: acc['635'], credit: fyo.pesa(5) });
  await je.sync();
  await je.submit();
  let error = '';
  try {
    await createSubAccount(fyo, {
      parent: '635',
      code: '635-01',
      name: 'Lỗ con',
    });
  } catch (e) {
    error = String((e as Error).message);
  }
  t.ok(/has ledger rows of its own/.test(error), `refused: ${error}`);
  t.equal(
    fyo.singles.AccountingSettings?.exchangeLossAccount,
    acc['635'],
    'exchangeLossAccount unchanged'
  );
});

test('a second sub-account under a group moves nothing', async (t) => {
  const out = (await createSubAccount(fyo, {
    parent: '515',
    code: '515-02',
    name: 'Lãi khác',
  })) as Any;
  t.deepEqual(
    [out.parentMadeGroup, out.repointed ?? null],
    [false, null],
    'not made a group now; nothing re-pointed'
  );
});

test("a tax row's payment account, a loyalty program and a fixed asset move too (verifier-2 r33); the payment then posts", async (t) => {
  for (const n of ['1388', '131', '6421', '2112', '2141', '6422']) {
    acc[n] = await byNumber(n);
  }
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Khách Con',
      role: 'Customer',
      defaultAccount: acc['131'],
    })
    .sync();
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Thuế TT Con',
      details: [
        {
          account: '33311-01 - Thuế GTGT đầu ra con',
          rate: 10,
          payment_account: acc['1388'],
        },
      ],
    })
    .sync();
  await fyo.doc
    .getNewDoc('LoyaltyProgram', {
      name: 'Điểm Con',
      fromDate: '2026-01-01',
      toDate: '2026-12-31',
      isEnabled: true,
      conversionFactor: 1,
      expenseAccount: acc['6421'],
    })
    .sync();
  await fyo.doc
    .getNewDoc('FixedAsset', {
      name: 'Máy Con',
      assetName: 'Máy Con',
      inServiceDate: '2026-01-15',
      cost: fyo.pesa(12000000),
      usefulLifeMonths: 12,
      method: 'Straight Line',
      firstMonthRule: 'Next Month',
      assetAccount: acc['2112'],
      accumulatedDepreciationAccount: acc['2141'],
      depreciationExpenseAccount: acc['6422'],
    })
    .sync();
  acc['242'] = await byNumber('242');
  await fyo.doc
    .getNewDoc('AllocationSchedule', {
      name: 'Phân bổ Con',
      kind: 'Prepaid Expense',
      total: fyo.pesa(1200000),
      startMonth: '2026-02',
      months: 12,
      balanceAccount: acc['242'],
      targetAccount: acc['6421'],
    })
    .sync();
  const before = (await groupAccountReferences(fyo)).length;

  const moved: Any[] = [];
  for (const [parent, code] of [
    ['242', '242-01'],
    ['1388', '1388-01'],
    ['6421', '6421-01'],
    ['2112', '2112-01'],
    ['2141', '2141-01'],
    ['6422', '6422-01'],
  ]) {
    const out = (await createSubAccount(fyo, {
      parent,
      code,
      name: `Con ${code}`,
    })) as Any;
    moved.push(
      ...out.repointed.moved.map((r: Any) => [
        r.schemaName,
        r.name,
        r.fieldname,
        r.account.split(' ')[0],
      ])
    );
  }
  t.deepEqual(
    moved,
    [
      ['AllocationSchedule', 'Phân bổ Con', 'balanceAccount', '242-01'],
      ['Tax', 'Thuế TT Con', 'payment_account', '1388-01'],
      ['LoyaltyProgram', 'Điểm Con', 'expenseAccount', '6421-01'],
      ['AllocationSchedule', 'Phân bổ Con', 'targetAccount', '6421-01'],
      ['FixedAsset', 'Máy Con', 'assetAccount', '2112-01'],
      ['FixedAsset', 'Máy Con', 'accumulatedDepreciationAccount', '2141-01'],
      ['FixedAsset', 'Máy Con', 'depreciationExpenseAccount', '6422-01'],
    ],
    'moved: the payment account, the loyalty expense, the three asset accounts'
  );
  t.equal(
    (await groupAccountReferences(fyo)).length,
    before,
    'groupAccountReferences: nothing new names a group'
  );

  const sinv = fyo.doc.getNewDoc('SalesInvoice', {
    party: 'Khách Con',
    date: '2026-03-10',
  });
  await sinv.append('items', {
    item: 'Dịch vụ Con',
    quantity: 1,
    rate: fyo.pesa(1000),
    tax: 'Thuế TT Con',
  });
  await sinv.sync();
  await sinv.submit();
  const payment = (sinv as Any).getPayment();
  await payment.set('date', '2026-03-11');
  await payment.set('paymentMethod', 'Cash');
  await payment.sync();
  await payment.submit();
  const accounts = (
    (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['account'],
      filters: { referenceName: payment.name! },
    })) as { account: string }[]
  ).map((r) => r.account.split(' ')[0]);
  t.ok(
    accounts.includes('1388-01'),
    `the payment posts, the tax to 1388-01: ${accounts.join(', ')}`
  );
});

test('a tax row whose payment account is a group is listed by groupAccountReferences', async (t) => {
  // Saved on the leaf, then pointed at the group 1388 directly (as a
  // template saved before 1388 had sub-accounts): its payment would be
  // refused naming 1388, and the read says why.
  await fyo.doc
    .getNewDoc('Tax', {
      name: 'Thuế TT Nhóm',
      details: [
        {
          account: '33311-01 - Thuế GTGT đầu ra con',
          rate: 10,
          payment_account: '1388-01 - Con 1388-01',
        },
      ],
    })
    .sync();
  const [row] = (await fyo.db.getAllRaw('TaxDetail', {
    fields: ['name'],
    filters: { parent: 'Thuế TT Nhóm' },
  })) as { name: string }[];
  await fyo.db.update('TaxDetail', {
    name: row.name,
    payment_account: acc['1388'],
  });
  t.deepEqual(
    (await groupAccountReferences(fyo))
      .filter((r) => r.name === 'Thuế TT Nhóm')
      .map((r) => [r.schemaName, r.fieldname, r.account]),
    [['Tax', 'payment_account', acc['1388']]],
    'listed: Tax Thuế TT Nhóm payment_account names 1388'
  );
});

test('cleanup', async () => {
  await fyo.close();
});
