/**
 * Spike 04 / WP1.1 and WP1.2: the Vietnam (TT133) pack and sub-accounts.
 */
import { ModelNameEnum } from 'models/types';
import {
  createSubAccount,
  getAccountByCode,
} from 'models/baseModels/Account/accountCode';
import test, { Test } from 'tape';
import { getTestFyo } from 'tests/helpers';
import { setupVietnam } from 'tests/vietnam';
import pack from 'fixtures/verified/vn.json';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();

async function rejects(
  t: Test,
  promise: Promise<unknown>,
  code: string,
  msg: string
) {
  try {
    await promise;
    t.fail(`${msg}: did not throw`);
  } catch (error) {
    t.equal((error as { code?: string }).code, code, `${msg}: ${code}`);
  }
}

type Node = Record<string, unknown>;
function packCodes(): { code: string; name: string; type?: string }[] {
  const out: { code: string; name: string; type?: string }[] = [];
  const walk = (node: Node) => {
    for (const [key, value] of Object.entries(node)) {
      if (value && typeof value === 'object') {
        const child = value as Node;
        if (child.accountNumber) {
          out.push({
            code: child.accountNumber as string,
            name: key,
            type: child.accountType as string | undefined,
          });
        }
        walk(child);
      }
    }
  };
  walk(pack.tree as unknown as Node);
  return out;
}

test('setup: a company in Vietnam gets the TT133 pack', async (t) => {
  await setupVietnam(fyo);
  t.equal(
    await fyo.getValue(ModelNameEnum.SystemSettings, 'currency'),
    'VND',
    'currency VND'
  );
  for (const schemaName of ['SalesInvoice', 'PurchaseInvoice']) {
    t.deepEqual(
      ['invoiceSeries', 'invoiceNumber', 'invoiceDate'].map(
        (f) => !!fyo.getField(schemaName, f)
      ),
      [true, true, true],
      `${schemaName} has the e-invoice series, number and date`
    );
  }
});

test('every pack account exists, named <code> - <name>, with its code', async (t) => {
  const codes = packCodes();
  t.equal(codes.length, 132, '132 accounts in the pack');
  const rows = (await fyo.db.getAllRaw(ModelNameEnum.Account, {
    fields: ['name', 'accountNumber', 'rootType', 'accountType', 'isGroup'],
  })) as Record<string, unknown>[];
  const byCode = new Map(rows.map((r) => [r.accountNumber as string, r]));
  const missing = codes.filter(
    (c) => byCode.get(c.code)?.name !== `${c.code} - ${c.name}`
  );
  t.deepEqual(missing, [], 'all present under their names');
  t.equal(
    rows.filter((r) => !r.accountNumber).length,
    5,
    'only the five roots have no code (no setup bank account)'
  );

  const rootOf = (code: string) => byCode.get(code)?.rootType;
  t.deepEqual(
    [
      '111',
      '1331',
      '214',
      '242',
      '331',
      '33311',
      '3388',
      '411',
      '421',
      '4131',
      '911',
      '511',
      '515',
      '711',
      '632',
      '635',
      '642',
      '811',
      '821',
    ].map(rootOf),
    [
      'Asset',
      'Asset',
      'Asset',
      'Asset',
      'Liability',
      'Liability',
      'Liability',
      'Equity',
      'Equity',
      'Equity',
      'Equity',
      'Income',
      'Income',
      'Income',
      'Expense',
      'Expense',
      'Expense',
      'Expense',
      'Expense',
    ],
    'root types by class'
  );
  const typeOf = (code: string) => byCode.get(code)?.accountType;
  t.deepEqual(
    [
      '1111',
      '1121',
      '1122',
      '131',
      '331',
      '1331',
      '33311',
      '2141',
      '156',
      '632',
    ].map(typeOf),
    [
      'Cash',
      'Bank',
      'Bank',
      'Receivable',
      'Payable',
      'Tax',
      'Tax',
      'Accumulated Depreciation',
      'Stock',
      'Cost of Goods Sold',
    ],
    'account types for cash, bank, receivable, payable, tax'
  );
  t.deepEqual(
    ['111', '112', '1121', '333', '3331', '33311'].map(
      (c) => !!byCode.get(c)?.isGroup
    ),
    [true, true, false, true, true, false],
    'groups and leaves'
  );
});

test('VAT templates: 10, 8, 5, 0, KCT, KKKNT; output to 33311, input to 1331', async (t) => {
  const taxes = (await fyo.db.getAllRaw(ModelNameEnum.TaxDetail, {
    fields: ['parent', 'account', 'rate'],
  })) as { parent: string; account: string; rate: number }[];
  const got = taxes
    .map((r) => `${r.parent}:${r.account.split(' - ')[0]}:${r.rate}`)
    .sort();
  const want = ['10', '8', '5', '0', 'KCT', 'KKKNT']
    .flatMap((c) => {
      const rate = Number.isNaN(Number(c)) ? 0 : Number(c);
      return [`VAT-${c}-OUT:33311:${rate}`, `VAT-${c}-IN:1331:${rate}`];
    })
    .sort();
  t.deepEqual(got, want, '12 templates');
});

test('default accounts: round off and write off 811; exchange 515, 635, 4131', async (t) => {
  const settings = fyo.singles.AccountingSettings!;
  const code = (name: unknown) => String(name).split(' - ')[0];
  t.deepEqual(
    [
      'roundOffAccount',
      'writeOffAccount',
      'exchangeGainAccount',
      'exchangeLossAccount',
      'exchangeRevaluationAccount',
    ].map((f) => code(settings.get(f))),
    ['811', '811', '515', '635', '4131']
  );
});

test('WP1.2: sub-accounts under any account, nested, idempotent', async (t) => {
  const bank = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-01',
    name: 'Ngân hàng A - VND',
  });
  t.deepEqual(
    [bank.name, bank.created, bank.parentMadeGroup],
    ['1121-01 - Ngân hàng A - VND', true, true],
    '1121-01 created; 1121 becomes a group'
  );
  const sub = await getAccountByCode(fyo, '1121-01');
  t.deepEqual(
    [sub?.rootType, sub?.accountType, sub?.isGroup, sub?.currency],
    ['Asset', 'Bank', false, null],
    'it takes the parent root and account type'
  );
  t.equal(
    (await getAccountByCode(fyo, '1121'))?.isGroup,
    true,
    '1121 is a group'
  );

  const usd = await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-01',
    name: 'Ngân hàng A - USD',
    currency: 'USD',
  });
  t.equal(
    (await getAccountByCode(fyo, usd.accountNumber))?.currency,
    'USD',
    'a USD account'
  );

  const mid = await createSubAccount(fyo, {
    parent: '6422',
    code: '64228',
    name: 'Chi phí bằng tiền khác',
  });
  const deep = await createSubAccount(fyo, {
    parent: '64228',
    code: '642280',
    name: 'Chi phí khác không có hóa đơn',
  });
  t.deepEqual(
    [mid.parentAccount, deep.parentAccount, deep.created],
    ['6422 - Chi phí quản lý doanh nghiệp', mid.name, true],
    'nested: 642280 under 64228 under 6422'
  );
  t.equal(
    (await getAccountByCode(fyo, '64228'))?.isGroup,
    true,
    '64228 is now a group'
  );

  const again = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-01',
    name: 'Ngân hàng A - VND',
  });
  t.deepEqual(
    [again.created, again.parentMadeGroup],
    [false, false],
    'again: nothing created'
  );

  await rejects(
    t,
    createSubAccount(fyo, { parent: '1121', code: '1121-01', name: 'Khác' }),
    'ACCOUNT_CODE_CONFLICT',
    'same code, other name'
  );
  await rejects(
    t,
    createSubAccount(fyo, { parent: '9999', code: '9999-01', name: 'X' }),
    'ACCOUNT_NOT_FOUND',
    'unknown parent'
  );
  await rejects(
    t,
    createSubAccount(fyo, {
      parent: '1122',
      code: '1122-01',
      name: 'Ngân hàng A - USD',
      currency: 'EUR',
    }),
    'ACCOUNT_CODE_CONFLICT',
    'same account, other currency'
  );

  // A parent with ledger rows of its own cannot hold sub-accounts.
  const je = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date: parseCalendarDate('2026-01-05'),
    accounts: [
      {
        account: '1111 - Tiền Việt Nam',
        debit: fyo.pesa(1000000),
        credit: fyo.pesa(0),
      },
      {
        account: '4111 - Vốn góp của chủ sở hữu',
        debit: fyo.pesa(0),
        credit: fyo.pesa(1000000),
      },
    ],
  });
  await je.sync();
  await je.submit();
  await rejects(
    t,
    createSubAccount(fyo, { parent: '1111', code: '1111-01', name: 'Quỹ' }),
    'ACCOUNT_HAS_POSTINGS',
    'parent with postings'
  );
  t.equal(
    (await getAccountByCode(fyo, '1111'))?.isGroup,
    false,
    '1111 unchanged'
  );

  // Codes are unique, also when an account is saved directly.
  const dup = fyo.doc.getNewDoc(ModelNameEnum.Account, {
    name: 'Trùng mã',
    parentAccount: '112 - Tiền gửi Ngân hàng',
    rootType: 'Asset',
    accountNumber: '1121-01',
  });
  try {
    await dup.sync();
    t.fail('duplicate code accepted');
  } catch (error) {
    t.match(String(error), /already used by 1121-01/, 'duplicate code refused');
  }
});

test('cleanup', async () => {
  await fyo.close();
});
