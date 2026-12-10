/**
 * `yarn rta:check --db` invariant 23 (Spike 05 / WP2.6) on a synthetic
 * backfilled company: a company file on disk with January–March 2026
 * booked through the agent tools (VND bank movements and USD receipts as
 * journal entries, their DigiBiz statements imported, and the Q1 sales
 * and purchase lists), its statements and Q1 return in a private directory
 * shaped like ~/.pacioli/rta. All data is made up (shared rule 9).
 */
import { spawnSync } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import os from 'os';
import path from 'path';
import { createServerFyo } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { VN_CHART } from 'tests/vietnam';
import { decideBatch } from '../batches';
import { invokeAgentTool } from '../invoke';

const ROOT = path.join(__dirname, '..', '..');
const APPROVER_TOKEN = 'test-approver-token-backfill-0123456';
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-backfill-test-'));
const DB = path.join(DIR, 'company', 'pacioli.books.db');

const money = (n: number, decimals: number) =>
  n.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });

/** A VCB DigiBiz statement (as the export, converted to CSV). */
function digibiz(
  currency: 'VND' | 'USD',
  month: string,
  opening: number,
  lines: [day: string, amount: number, description: string][]
): { csv: string; closing: number } {
  const d = currency === 'VND' ? 0 : 2;
  const last = new Date(Date.UTC(2026, Number(month), 0)).getUTCDate();
  let balance = opening;
  const rows = lines.map(([day, amount, description], i) => {
    balance = Math.round((balance + amount) * 100) / 100;
    const date = `${day}/${month}/2026`;
    return [
      i + 1,
      `${date} / 5213 - 10293847${i}${month}`,
      date,
      amount < 0 ? `"${money(-amount, d)}"` : '',
      amount > 0 ? `"${money(amount, d)}"` : '',
      `"${money(balance, d)}"`,
      description,
    ].join(',');
  });
  const csv = [
    ',,,"SAO KÊ TÀI KHOẢN\nSTATEMENT OF ACCOUNT",,,',
    'Chủ tài khoản/ Account name:,,CTY TNHH MAU THU,,,,',
    `Số tài khoản/ Account number:,,00112233445${
      currency === 'VND' ? '58' : '59'
    },,,,`,
    `Loại tiền/ Currency:,,${currency},,,,`,
    `Từ/ From:,,01/${month}/2026,,Đến/ To:,${last}/${month}/2026,`,
    `Số dư đầu kỳ/ Opening balance:,,"${money(opening, d)} ${currency}",,,,`,
    ',,,,,,',
    '"STT\nNo.","Ngày GD/\nTNX Date/ Số CT/ Doc No","Ngày hiệu lực2/\nEffective date","Số tiền ghi nợ/\nDebit","Số tiền ghi có/\nCredit","Số dư/\nBalance","Nội dung chi tiết/\nTransactions in detail"',
    ...rows,
    ',,,,,,',
    `Số dư cuối kỳ/ Closing balance:,,"${money(balance, d)} ${currency}",,,,`,
  ].join('\n');
  return { csv: `${csv}\n`, closing: balance };
}

// Made-up movements: VND in and out; USD receipts at rates that convert exactly.
const VND: Record<string, [string, number, string][]> = {
  '01': [['05', 12345679, 'KH mau chuyen tien']],
  '02': [['11', -1234571, 'CK den NCC mau']],
  '03': [['20', 2718283, 'KH mau chuyen tien lan 2']],
};
const USD: Record<string, [string, number, number][]> = {
  '01': [['08', 1000.5, 25400]],
  '02': [['14', 2003.25, 25500]],
  '03': [['23', 777.75, 25600]],
};

const SALES_LIST = `,,,,,BẢNG KÊ HOÁ ĐƠN, CHỨNG TỪ HÀNG HOÁ, DỊCH VỤ BÁN RA
,,,,,,,,,,,Đơn vị tiền: Đồng Việt Nam (VND)
STT,Ký hiệu hóa đơn,Số hóa đơn,Ngày,Mã số thuế người mua,Tên người mua,Mặt hàng,Giá trị HHDV bán ra chưa có thuế,Thuế suất,Thuế GTGT,Đơn vị tiền tệ
1,1C26TQQ,11,2026-02-10,9900000301,Công ty Khách hàng Mẫu Q,Dịch vụ mẫu,1234567,0.1,123457,VND
`;
const PURCHASE_LIST = `,,,,,BẢNG KÊ HOÁ ĐƠN CHỨNG TỪ HÀNG HOÁ DỊCH VỤ MUA VÀO
,,,,,,,,,,,Đơn vị tiền: Đồng Việt Nam (VND)
STT,Ký hiệu hóa đơn,Số hóa đơn,Ngày,Mã số thuế người bán,Tên người bán,Mặt hàng,Giá trị HHDV mua vào chưa có thuế,Thuế suất,Thuế GTGT,Đơn vị tiền tệ
1,1C26AQQ,77,2026-03-03,9900000302,Công ty Nhà cung cấp Mẫu Q,Dịch vụ mẫu,345679,0.08,27654,VND
2,1C26AQR,79,2026-03-17,9900000303,Công ty Nhà cung cấp Mẫu R,Phần mềm mẫu,55013,,0,VND
`;
const EXPECTED = {
  _comment: 'Synthetic (rule 9).',
  q1_2026: {
    sales: 1234567,
    outputVat: 123457,
    purchases: 400692,
    inputVat: 27654,
    vatCarriedForward: 0,
  },
};

function write(rel: string, text: string) {
  const file = path.join(DIR, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

function check(dir: string, ...extra: string[]) {
  return checkWith({}, dir, ...extra);
}

function checkWith(
  env: Record<string, string>,
  dir: string,
  ...extra: string[]
) {
  const run = spawnSync(
    path.join(ROOT, 'scripts', 'runner.sh'),
    [
      path.join(ROOT, 'scripts', 'rta', 'check.ts'),
      // First: check.ts takes a flag's first occurrence.
      ...extra,
      '--dir',
      dir,
      '--db',
      DB,
      '--only',
      '23',
      '--through',
      '2026-03',
      '--sales-account',
      '5113',
      '--purchase-account',
      '6422',
    ],
    {
      cwd: ROOT,
      encoding: 'utf8',
      timeout: 300_000,
      env: {
        ...process.env,
        PACIOLI_AGENT_TOOL_TOKEN: '',
        // brief 10 H3a (agent r194): the CLI without ts-node's type check
        // on each start (tsc checks it once per round; core r103 sets the
        // same in runner.sh).
        TS_NODE_TRANSPILE_ONLY: 'true',
        ...env,
      },
    }
  );
  return { status: run.status, out: `${run.stdout}${run.stderr}` };
}
const hash = () =>
  crypto.createHash('sha256').update(fs.readFileSync(DB)).digest('hex');

test('setup: a synthetic company booked January–March 2026, on disk', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  fs.mkdirSync(path.dirname(DB), { recursive: true });
  const fyo = createServerFyo();
  await setupInstance(
    DB,
    {
      logo: null,
      companyName: 'Backfill test',
      country: 'Vietnam',
      fullname: 'Test',
      email: 'test@example.invalid',
      bankName: 'Test',
      currency: 'VND',
      fiscalYearStart: '2026-01-01',
      fiscalYearEnd: '2026-12-31',
      chartOfAccounts: VN_CHART,
    },
    fyo
  );
  const vnd = await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-01',
    name: 'Ngân hàng Mẫu (VND)',
  });
  // A second VND bank account: the statements must say which one is theirs.
  await createSubAccount(fyo, {
    parent: '1121',
    code: '1121-02',
    name: 'Ngân hàng Khác (VND)',
  });
  const usd = await createSubAccount(fyo, {
    parent: '1122',
    code: '1122-01',
    name: 'Ngân hàng Mẫu (USD)',
    currency: 'USD',
  });
  let seq = 0;
  const who = { agentId: 'backfill-test', reason: 'synthetic backfill' };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const run = async (
    name: string,
    input: Record<string, unknown>
  ): Promise<any> =>
    (
      await invokeAgentTool(fyo, name, {
        idempotencyKey: `backfill-${++seq}`,
        ...who,
        ...input,
      })
    ).result;

  const drafts: { schemaName: string; name: string }[] = [];
  const je = async (date: string, lines: Record<string, unknown>[]) => {
    const out = await run('create_draft_journal_entry', {
      date,
      referenceNumber: `PK-${date}`,
      userRemark: 'synthetic backfill',
      lines,
    });
    drafts.push({
      schemaName: 'JournalEntry',
      name: out.name ?? out.draft?.name,
    });
  };
  let vndBalance = 0;
  let usdBalance = 0;
  for (const month of ['01', '02', '03']) {
    const s = digibiz('VND', month, vndBalance, VND[month]);
    vndBalance = s.closing;
    write(
      `source/2026/vcb/lich-su-giao-dich-tai-khoan-VND-${month}.2026.csv`,
      s.csv
    );
    const imported = await run('import_bank_statement', {
      account: vnd.name,
      layout: 'vcb',
      content: s.csv,
      source: `VND-${month}`,
    });
    t.equal(imported.created, 1, `VND ${month}: statement imported`);
    for (const [day, amount] of VND[month]) {
      const a = String(Math.abs(amount));
      await je(
        `2026-${month}-${day}`,
        amount > 0
          ? [
              { account: '1121-01', debit: a },
              { account: '711', credit: a },
            ]
          : [
              { account: '811', debit: a },
              { account: '1121-01', credit: a },
            ]
      );
    }
    const u = digibiz(
      'USD',
      month,
      usdBalance,
      USD[month].map(([day, amount]) => [day, amount, 'Inward remittance'])
    );
    usdBalance = u.closing;
    write(
      `source/2026/vcb/lich-su-giao-dich-tai-khoan-USD-${month}.2026.csv`,
      u.csv
    );
    const usdImported = await run('import_bank_statement', {
      account: '1122-01',
      layout: 'vcb',
      content: u.csv,
      source: `USD-${month}`,
    });
    t.deepEqual(
      [usdImported.currency, usdImported.created],
      ['USD', USD[month].length],
      `USD ${month}: statement imported in USD`
    );
    for (const [day, amount, rate] of USD[month]) {
      await je(`2026-${month}-${day}`, [
        {
          account: '1122-01',
          foreignDebit: amount.toFixed(2),
          exchangeRate: String(rate),
        },
        { account: '711', credit: String(Math.round(amount * rate)) },
      ]);
    }
  }
  write('source/2026/sales-lists/bang-ke-ban-ra-q1-2026.csv', SALES_LIST);
  write('source/2026/purchases/bang-ke-mua-vao-q1-2026.csv', PURCHASE_LIST);
  write('expected.json', JSON.stringify(EXPECTED, null, 2));
  const sales = await run('import_sales_invoices', {
    layout: 'vat-list',
    content: SALES_LIST,
    account: '5113',
  });
  const purchases = await run('import_purchase_invoices', {
    layout: 'vat-list',
    content: PURCHASE_LIST,
    account: '6422',
    // The row with no rate and no VAT is KCT, as lead books RTA's.
    blankRate: 'KCT',
  });
  t.deepEqual([sales.created, purchases.created], [1, 2], 'Q1 invoices');
  drafts.push(...sales.drafts, ...purchases.drafts);

  const req = await run('request_batch_approval', { documents: drafts });
  await decideBatch(
    fyo,
    req.batch.id,
    {
      decision: 'approve',
      approverId: 'human-1',
      approverKind: 'human',
      reason: 'checked',
    },
    APPROVER_TOKEN
  );
  const posted = await run('submit_batch', { batchId: req.batch.id });
  t.equal(posted.posted, drafts.length, `${drafts.length} documents posted`);
  await fyo.close();
  t.ok(usd.name, 'USD account');
});

test('rta:check --db invariant 23: the backfilled company passes', (t) => {
  const before = hash();
  // #54 (lead r40): rta:check never runs the test runner's books-sound
  // check. Here it runs with every condition the check would take (IS_TEST
  // and the run's TMPDIR inherited, its companies under that folder or in
  // memory, BOOKS_SOUND=on), under a spy (tests/serverCompanySpy.cjs).
  const spyOut = path.join(DIR, 'server-company-spy.jsonl');
  const { status, out } = checkWith(
    {
      NODE_OPTIONS: `${
        process.env.NODE_OPTIONS ?? ''
      } --require ${JSON.stringify(
        path.join(ROOT, 'tests', 'serverCompanySpy.cjs')
      )}`.trim(),
      PACIOLI_SPY_OUT: spyOut,
      BOOKS_SOUND: 'on',
    },
    DIR,
    '--bank',
    'VND=1121-01',
    '--blank-rate',
    'KCT'
  );
  t.equal(status, 0, 'exit 0');
  t.equal(process.env.IS_TEST, 'true', 'IS_TEST set, and passed on');
  const events = fs.existsSync(spyOut)
    ? fs
        .readFileSync(spyOut, 'utf8')
        .trim()
        .split('\n')
        .map(
          (l) =>
            JSON.parse(l) as { event: string; hook?: string; file?: string }
        )
    : [];
  t.ok(
    events.some((e) => e.event === 'read'),
    'the spy saw rta:check make its companies (createServerFyo)'
  );
  t.deepEqual(
    // Loaded is not run (rta:check imports tests/vietnam.ts, which imports
    // tests/helpers.ts, which imports the check): the spy wraps the check's
    // functions as it loads and records any call.
    events.filter(
      (e) =>
        !(e.event === 'loaded' && /booksSound/.test(e.file ?? '')) &&
        (e.event !== 'read' || e.hook !== 'undefined')
    ),
    [],
    'no hook registered or found; the check never called, the harness never loaded'
  );
  t.ok(
    /^\[23\] .* PASS  month-end balances 6\/6 equal to the statements \(USD, VND\), VAT Q1 equal, trial balance balanced, re-import: 0 sources created something, 0 conflicts, 0 sources failed, 0 refused$/m.test(
      out
    ),
    out.split('\n').find((l) => l.startsWith('[23]')) ?? out.slice(-2000)
  );
  t.equal(hash(), before, 'the company file is not changed');
  t.end();
});

test('rta:check --db invariant 23: without --blank-rate the KCT row is refused, listed, not a failure', (t) => {
  const { status, out } = check(DIR, '--bank', 'VND=1121-01');
  t.equal(status, 0, 'exit 0');
  t.ok(
    /PASS .* 0 conflicts, 0 sources failed, 1 refused$/m.test(out),
    out.split('\n').find((l) => l.startsWith('[23]')) ?? out.slice(-2000)
  );
  t.ok(
    /re-import refused \(listed, not a failure\): bang-ke-mua-vao-q1-2026\.csv .*rate-missing/.test(
      out
    ),
    'the row and why'
  );
  const bad = check(DIR, '--blank-rate', '10');
  t.equal(bad.status, 1, '--blank-rate 10: exit 1');
  t.ok(
    /--blank-rate must be KCT, KKKNT or 0/.test(bad.out),
    bad.out.slice(-300)
  );
  t.end();
});

test('rta:check --db: stale copies of its own are removed at start, nothing else', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-sweep-'));
  // Removed even when an assertion fails or the test throws.
  t.teardown(() => {
    for (const n of fs.readdirSync(root))
      if (fs.lstatSync(path.join(root, n)).isDirectory())
        fs.chmodSync(path.join(root, n), 0o700);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const old = (Date.now() - 2 * 60 * 60 * 1000) / 1000;
  // #57: a fresh copy is stamped "now" explicitly, as a stale one is
  // stamped two hours back: check.ts compares the times with Date.now(),
  // which a pinned test clock moves and the file system does not.
  const now = Date.now() / 1000;
  const make = (name: string, mode: number, file: string, stale: boolean) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, file), 'x');
    fs.chmodSync(dir, mode);
    const at = stale ? old : now;
    fs.utimesSync(path.join(dir, file), at, at);
    fs.utimesSync(dir, at, at);
    return dir;
  };
  const stale = make('rta-check-Aa1Bb2', 0o700, 'c.books.db', true);
  const kept = [
    make('rta-check-Cc3Dd4', 0o700, 'c.books.db', false), // fresh
    make('rta-check-Ee5Ff6', 0o755, 'c.books.db', true), // not private
    make('rta-check-Gg7Hh8', 0o700, 'notes.txt', true), // not a copy
    make('rta-check-test-Ii9Jj0', 0o700, 'c.books.db', true), // not its name
  ];
  // Stale and private, but holding a directory or a symlink named like a
  // copy: left alone, with what they point to, and reported.
  const outside = path.join(root, 'outside');
  fs.mkdirSync(outside);
  fs.writeFileSync(path.join(outside, 'keep.txt'), 'x');
  const subdir = path.join(root, 'rta-check-Kk1Ll2');
  fs.mkdirSync(path.join(subdir, 'x.db'), { recursive: true });
  fs.writeFileSync(path.join(subdir, 'x.db', 'keep.txt'), 'x');
  const linked = path.join(root, 'rta-check-Mm3Nn4');
  fs.mkdirSync(linked);
  fs.symlinkSync(path.join(outside, 'keep.txt'), path.join(linked, 'y.db'));
  for (const d of [subdir, linked]) {
    fs.chmodSync(d, 0o700);
    fs.utimesSync(d, old, old);
  }
  fs.utimesSync(path.join(subdir, 'x.db'), old, old);
  kept.push(subdir, linked);
  const { out } = checkWith(
    { TMPDIR: root },
    DIR,
    '--bank',
    'VND=1121-01',
    '--blank-rate',
    'KCT'
  );
  t.ok(
    /removed 1 stale temporary copies of a company file/.test(out),
    'one copy removed'
  );
  t.notOk(fs.existsSync(stale), 'the stale copy is gone');
  t.ok(
    kept.every((d) => fs.existsSync(d)),
    'fresh, non-private, non-copy and other-named directories are kept'
  );
  t.ok(
    fs.existsSync(path.join(subdir, 'x.db', 'keep.txt')),
    'a directory named x.db is left with what is inside it'
  );
  t.ok(
    fs.lstatSync(path.join(linked, 'y.db')).isSymbolicLink() &&
      fs.existsSync(path.join(outside, 'keep.txt')),
    'a symlink named y.db is left, and so is its target'
  );
  const report = out.split('\n').find((l) => l.startsWith('left alone '));
  t.ok(
    report &&
      /^left alone 3 temporary directories that hold something other than copies: /.test(
        report
      ) &&
      [subdir, linked, kept[2]].every((d) => report.includes(d)),
    `the directory, the symlink and the non-copy are reported: ${report}`
  );
  t.deepEqual(
    fs
      .readdirSync(root)
      .filter((n) => /^rta-check-/.test(n))
      .sort(),
    kept.map((d) => path.basename(d)).sort(),
    "this run's own copy is removed at exit"
  );
  t.end();
});

test('rta:check --db invariant 23: a difference fails, and says where', (t) => {
  // February's VND statement closes 1 đồng higher.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-backfill-mut-'));
  fs.cpSync(DIR, dir, { recursive: true });
  const feb = path.join(
    dir,
    'source/2026/vcb/lich-su-giao-dich-tai-khoan-VND-02.2026.csv'
  );
  fs.writeFileSync(
    feb,
    fs
      .readFileSync(feb, 'utf8')
      .replace(
        'Closing balance:,,"11,111,108 VND"',
        'Closing balance:,,"11,111,109 VND"'
      )
  );
  const exp = path.join(dir, 'expected.json');
  fs.writeFileSync(
    exp,
    fs.readFileSync(exp, 'utf8').replace('"sales": 1234567', '"sales": 1234568')
  );
  const { status, out } = check(dir, '--bank', 'VND=1121-01');
  t.equal(status, 1, 'exit 1');
  t.ok(
    /^\[23\] .* FAIL  month-end balances 5\/6 equal/m.test(out),
    'one month-end differs'
  );
  t.ok(
    /VND 2026-02-28 \(1121-01\): Pacioli 11111108, statement 11111109, difference -1/.test(
      out
    ),
    'the month, the account and the difference'
  );
  t.ok(
    /Q1 sales: Pacioli 1234567, the return 1234568/.test(out),
    'the VAT figure that differs'
  );
  t.ok(
    /re-import conflict: lich-su-giao-dich-tai-khoan-VND-02\.2026\.csv: CONFLICT: .*other balances/.test(
      out
    ),
    'the re-imported statement with other balances: a conflict'
  );
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('rta:check --db invariant 23: a USD statement that differs, in USD', (t) => {
  // March's USD statement closes 0.01 USD higher.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-backfill-usd-'));
  fs.cpSync(DIR, dir, { recursive: true });
  const mar = path.join(
    dir,
    'source/2026/vcb/lich-su-giao-dich-tai-khoan-USD-03.2026.csv'
  );
  const text = fs.readFileSync(mar, 'utf8');
  t.ok(text.includes('Closing balance:,,"3,781.50 USD"'), 'the fixture');
  fs.writeFileSync(
    mar,
    text.replace(
      'Closing balance:,,"3,781.50 USD"',
      'Closing balance:,,"3,781.51 USD"'
    )
  );
  const { status, out } = check(dir, '--bank', 'VND=1121-01');
  t.equal(status, 1, 'exit 1');
  t.ok(
    /^\[23\] .* FAIL  month-end balances 5\/6 equal/m.test(out),
    'one month-end differs'
  );
  t.ok(
    /USD 2026-03-31 \(1122-01\): Pacioli 3781\.50?, statement 3781\.51, difference -0\.01/.test(
      out
    ),
    'the foreign balance against the statement, in USD'
  );
  t.ok(
    /re-import conflict: lich-su-giao-dich-tai-khoan-USD-03\.2026\.csv: CONFLICT: /.test(
      out
    ),
    'the USD statement re-imported with other balances: a conflict'
  );
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('rta:check --db invariant 23: a source the tool refuses whole is a failure, not a conflict', (t) => {
  // A new sales row, and a group --sales-account: the import refuses the
  // whole list (VALIDATION_ERROR), which is no conflict.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-backfill-grp-'));
  fs.cpSync(DIR, dir, { recursive: true });
  fs.appendFileSync(
    path.join(dir, 'source/2026/sales-lists/bang-ke-ban-ra-q1-2026.csv'),
    '2,1C26TQQ,12,2026-03-12,9900000301,Công ty Khách hàng Mẫu Q,Dịch vụ mẫu,100030,0.1,10003,VND\n'
  );
  const { status, out } = check(
    dir,
    '--bank',
    'VND=1121-01',
    '--sales-account',
    '1121'
  );
  t.equal(status, 1, 'exit 1');
  t.ok(
    /0 conflicts, 1 sources failed/.test(out),
    out.split('\n').find((l) => l.startsWith('[23]')) ?? out.slice(-2000)
  );
  t.ok(
    /re-import failed: bang-ke-ban-ra-q1-2026\.csv: VALIDATION_ERROR: /.test(
      out
    ),
    'which source, and why'
  );
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('rta:check --db invariant 23: re-import of a source not in the books', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rta-backfill-new-'));
  fs.cpSync(DIR, dir, { recursive: true });
  const list = path.join(
    dir,
    'source/2026/purchases/bang-ke-mua-vao-q1-2026.csv'
  );
  fs.appendFileSync(
    list,
    '2,1C26AQQ,78,2026-03-09,9900000302,Công ty Nhà cung cấp Mẫu Q,Dịch vụ mẫu,11113,0.08,889,VND\n'
  );
  const before = hash();
  const { status, out } = check(dir, '--bank', 'VND=1121-01');
  t.equal(status, 1, 'exit 1');
  t.ok(/re-import: 1 sources created something/.test(out), 'listed');
  t.ok(
    /re-import created bang-ke-mua-vao-q1-2026\.csv: 1 invoices/.test(out),
    'which source'
  );
  t.equal(hash(), before, 'created on the copy only');
  fs.rmSync(dir, { recursive: true, force: true });
  t.end();
});

test('rta:check --db invariant 23: two VND bank accounts and no --bank', (t) => {
  const { status, out } = check(DIR);
  t.equal(status, 1, 'exit 1');
  t.ok(
    /\d+ VND bank accounts \([^)]*1121-01, 1121-02[^)]*\): say which with --bank VND=<code>/.test(
      out
    ),
    'it asks which account the VND statements are for'
  );
  t.ok(
    /month-end balances 3\/3 equal to the statements \(USD\)/.test(out),
    'the USD account (the only one) is still checked'
  );
  t.end();
});

test('cleanup', (t) => {
  fs.rmSync(DIR, { recursive: true, force: true });
  t.end();
});
