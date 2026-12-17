/**
 * Task vn10 (#108): B09-DNN's V.1, V.2, V.4, V.6, V.7, V.8 and V.12, the
 * tables that were left to the accountant.
 *
 * A synthetic TT133 company with a balance on every account these tables
 * read, at the end of 2025 and of 2026, worked by hand (millions) in
 * `AT_2025` and `IN_2026` below; the other side is always capital (4111).
 * - Long-term money on the accounts that can hold it: a 24-month deposit
 *   (1281-24) and a 3-year prepaid rent (242-36). Pacioli keeps no due
 *   dates, so B01b-DNN has them on its short-term lines; V.2 and V.8 are
 *   compared with both sides of B01b together.
 * - 2027: the investment in another company (228) is sold.
 * - 2028: an account of the company's own that fits no line, for each check.
 *
 * All names and figures are made up (shared rule 9).
 */
import { createSubAccount } from 'models/baseModels/Account/accountCode';
import { ModelNameEnum } from 'models/types';
import { STATUTORY_FORMS } from 'regional/forms';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { renderForm } from '../print/formPdf';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const fyo = getTestFyo();
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const own = new Map<string, string>();
const named = (code: string) => own.get(code) ?? accountName(code);
/** Debits positive, credits negative, in millions; capital takes the rest. */
async function je(date: string, lines: [string, number][]) {
  const rest = -lines.reduce((sum, [, v]) => sum + v, 0);
  const doc = fyo.doc.getNewDoc(ModelNameEnum.JournalEntry, {
    entryType: 'Journal Entry',
    date,
    accounts: [...lines, ...(rest ? [['4111', rest] as const] : [])].map(
      ([code, v]) => ({
        account: named(code),
        debit: fyo.pesa(v > 0 ? v * 1000000 : 0),
        credit: fyo.pesa(v < 0 ? -v * 1000000 : 0),
      })
    ),
  });
  await doc.sync();
  await doc.submit();
}
const form = async (id: string, args: Record<string, unknown>) =>
  (await invokeAgentTool(fyo, 'get_statutory_form', { form: id, ...args }))
    .result as Any;
const line = (f: Any, code: string) =>
  f.lines.find((l: Any) => l.code === code);
const M = (millions: number) => `${millions * 1000000}.00`;
const num = (f: Any, code: string, column = 'current') =>
  Number(line(f, code).amounts[column]) / 1000000;
/** Each line's end and beginning of the year, in millions. */
const at = (f: Any, codes: string[]) =>
  Object.fromEntries(codes.map((c) => [c, [num(f, c), num(f, c, 'opening')]]));
const ties = (f: Any) => f.checks.map((c: Any) => [c.id, c.ties]);
const END = (year: number) => ({ asOf: `${year}-12-31` });

const AT_2025: [string, number][] = [
  ['1111', 5],
  ['1112', 1],
  ['1121-02', 20],
  ['1122-03', 3],
  ['121', 40],
  ['1281-06', 100],
  ['2291', -4],
  ['2293', -1],
  ['2294', -2],
  ['152', 10],
  ['153', 2],
  ['154', 5],
  ['155', 8],
  ['1561', 30],
  ['1562', 1],
  ['217', 200],
  ['2147', -20],
  ['2411', 15],
  ['2413', 5],
  ['242-05', 6],
  ['1331', 3],
  ['33311', -2],
  ['3521', -4],
  ['3524', -1],
];
const IN_2026: [string, number][] = [
  ['1111', 2],
  ['1121-02', 10],
  ['1123', 2],
  ['121', 10],
  ['1281-06', -30],
  ['1281-24', 60],
  ['1288', 25],
  ['2281', 80],
  ['2291', -2],
  ['2292', -9],
  ['2294', -1],
  ['151', 3],
  ['152', 2],
  ['153', -1],
  ['154', 4],
  ['155', -2],
  ['1561', 10],
  ['1562', 1],
  ['1567', 50],
  ['157', 4],
  ['217', 90],
  ['217', -50],
  ['2147', -12],
  ['2147', 8],
  ['2411', -15],
  ['2412', 70],
  ['2413', 6],
  ['242-05', -2],
  ['242-36', 36],
  ['1331', 4],
  ['1332', 2],
  ['3334', 5],
  ['33311', -6],
  ['3521', -2],
  ['3522', -7],
  ['3524', -2],
];

test('setup: every account the tables read, at two year ends', async (t) => {
  for (const [code, parent, name] of [
    ['1281-06', '1281', 'Tiền gửi 6 tháng (thử nghiệm)'],
    ['1281-24', '1281', 'Tiền gửi 24 tháng (thử nghiệm)'],
    ['242-36', '242', 'Tiền thuê trả trước 3 năm (thử nghiệm)'],
  ])
    own.set(code, (await createSubAccount(fyo, { parent, code, name })).name);
  await je('2025-12-31', AT_2025);
  await je('2026-06-30', IN_2026);
  t.end();
});

test('V.1 cash, V.4 stock, V.7 construction, V.12 provisions: by hand, and as B01b-DNN', async (t) => {
  const b = await form('VN-B01b-DNN', END(2026));
  const v1 = await form('VN-B09-DNN-V01', END(2026));
  t.deepEqual(
    at(v1, ['1a', '1b', '1T']),
    { '1a': [8, 6], '1b': [35, 23], '1T': [43, 29] },
    'V.1: on hand 8, at the bank 35'
  );
  const v4 = await form('VN-B09-DNN-V04', END(2026));
  t.deepEqual(
    at(v4, ['4a', '4b', '4c', '4d', '4e', '4g', '4h', '4T']),
    {
      '4a': [3, 0],
      '4b': [12, 10],
      '4c': [1, 2],
      '4d': [9, 5],
      '4e': [6, 8],
      '4g': [92, 31],
      '4h': [4, 0],
      '4T': [127, 56],
    },
    'V.4: seven kinds of stock; 156 with its three sub-accounts'
  );
  const v7 = await form('VN-B09-DNN-V07', END(2026));
  t.deepEqual(
    at(v7, ['7a', '7b', '7c', '7T']),
    { '7a': [0, 15], '7b': [70, 0], '7c': [11, 5], '7T': [81, 20] },
    'V.7'
  );
  const v12 = await form('VN-B09-DNN-V12', END(2026));
  t.deepEqual(
    at(v12, ['12a', '12b', '12c', '12T']),
    { '12a': [6, 4], '12b': [7, 0], '12c': [3, 1], '12T': [16, 5] },
    'V.12'
  );
  for (const [f, total, b01b] of [
    [v1, '1T', '110'],
    [v4, '4T', '141'],
    [v7, '7T', '240'],
    [v12, '12T', '417'],
  ] as const) {
    t.deepEqual(
      line(f, total).amounts,
      line(b, b01b).amounts,
      `${f.form.id}: its total is B01b-DNN's ${b01b}, both columns`
    );
    t.ok(
      f.checks.length === 1 && f.checks[0].ties,
      `${f.form.id}: its check ties`
    );
  }
  t.end();
});

test('V.2 investments: by hand; every B01b-DNN line 121, 128, 228 and 229 can reach', async (t) => {
  const f = await form('VN-B09-DNN-V02', END(2026));
  t.deepEqual(
    at(f, ['2a', '2b1', '2b2', '2b', '2k', '2c1', '2c2', '2c']),
    {
      '2a': [50, 40],
      '2b1': [130, 100],
      '2b2': [25, 0],
      '2b': [155, 100],
      '2k': [80, 0],
      '2c1': [6, 4],
      '2c2': [9, 0],
      '2c': [15, 4],
    },
    'the 24-month deposit is in term deposits, the loan in 1288 in the others; 2293 and 2294 are not investments'
  );
  t.deepEqual(
    ties(f),
    [
      ['held-to-maturity-equals-128', true],
      ['investment-provisions-equal-229', true],
    ],
    'its checks tie'
  );
  const b = await form('VN-B01b-DNN', END(2026));
  for (const c of ['current', 'opening']) {
    t.equal(num(f, '2a', c), num(b, '121', c), `${c}: a) = 121`);
    t.equal(
      num(f, '2b', c),
      num(b, '123', c) + num(b, '253', c),
      `${c}: b) = 123 and, long-term, 253`
    );
    t.equal(num(f, '2k', c), num(b, '251', c), `${c}: 228 = 251`);
    t.equal(
      num(f, '2c', c),
      -num(b, '122', c) - num(b, '252', c),
      `${c}: c) = 122 and 252, positive here`
    );
  }
  t.end();
});

test('V.8 other assets: by hand; every B01b-DNN line 242, 133 and 333 can reach', async (t) => {
  const f = await form('VN-B09-DNN-V08', END(2026));
  t.deepEqual(
    at(f, ['8a', '8b']),
    { '8a': [40, 6], '8b': [14, 3] },
    'prepaid 4 + 36; VAT 9 and income tax paid over 5, the VAT owed (8) not taken off'
  );
  const b = await form('VN-B01b-DNN', END(2026));
  for (const c of ['current', 'opening'])
    t.equal(
      num(f, '8a', c) + num(f, '8b', c),
      num(b, '150', c) + num(b, '260', c),
      `${c}: = 150 and, long-term, 260`
    );
  t.end();
});

test('V.6 investment property: what moved, and as B01b-DNN', async (t) => {
  const f = await form('VN-B09-DNN-V06', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  const moves = (code: string) =>
    ['periodOpening', 'increase', 'decrease', 'periodClosing'].map((c) =>
      num(f, code, c)
    );
  t.deepEqual(moves('6.1'), [200, 90, 50, 240], 'cost');
  t.deepEqual(moves('6.2'), [20, 12, 8, 24], 'depreciation');
  t.deepEqual(
    [num(f, '6.3', 'periodOpening'), num(f, '6.3', 'periodClosing')],
    [180, 216],
    'net book value'
  );
  const b = await form('VN-B01b-DNN', END(2026));
  t.equal(num(f, '6.3', 'periodClosing'), num(b, '230'), '= 230');
  t.equal(num(f, '6.3', 'periodOpening'), num(b, '230', 'opening'), 'opening');
  t.end();
});

test('the line for 228 shows only with a balance, the same everywhere', async (t) => {
  const everywhere = async (year: number) => {
    const f = await form('VN-B09-DNN-V02', END(year));
    const { csv } = await form('VN-B09-DNN-V02', {
      ...END(year),
      format: 'csv',
    });
    const pdf = (
      await invokeAgentTool(fyo, 'print_statutory_form', {
        form: 'VN-B09-DNN-V02',
        ...END(year),
      })
    ).result as Any;
    const drawn = (await renderForm(pdf.model)).texts.join(' ');
    return [
      !!line(f, '2k'),
      /dòng do Pacioli thêm; mẫu in/.test(csv),
      /dòng do Pacioli thêm; mẫu in/.test(drawn),
    ];
  };
  t.deepEqual(await everywhere(2025), [false, false, false], '2025: none');
  t.deepEqual(await everywhere(2026), [true, true, true], '2026: 80');
  await je('2027-03-01', [['2281', -80]]);
  t.deepEqual(
    await everywhere(2027),
    [true, true, true],
    '2027: sold, but it was there when the year began'
  );
  t.deepEqual(
    line(await form('VN-B09-DNN-V02', END(2027)), '2k').amounts,
    { current: M(0), opening: M(80) },
    '0 and 80'
  );
  t.deepEqual(await everywhere(2028), [false, false, false], '2028: gone');
  t.end();
});

test("an account of the company's own that fits no line fails its table's check", async (t) => {
  const numbers = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'parentAccount'],
  })) as { name: string; accountNumber: string; parentAccount: string }[];
  const beside = (code: string) =>
    numbers.find((a) => a.accountNumber === code)!.parentAccount;
  for (const [code, parent] of [
    ['128-9', '128'],
    ['229-9', '229'],
    ['241-9', '241'],
    ['352-9', '352'],
  ])
    own.set(
      code,
      (await createSubAccount(fyo, { parent, code, name: `Mẫu ${code}` })).name
    );
  for (const [code, sibling] of [
    ['118', '111'],
    ['158', '156'],
  ]) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.Account, {
      name: `${code} - Mẫu`,
      accountNumber: code,
      parentAccount: beside(sibling),
      rootType: 'Asset',
      isGroup: false,
    });
    await doc.sync();
    own.set(code, doc.name as string);
  }
  await je('2028-05-01', [
    ['118', 1],
    ['128-9', 2],
    ['229-9', -3],
    ['158', 4],
    ['241-9', 5],
    ['352-9', -6],
  ]);
  for (const [v, id, off] of [
    ['V01', 'cash-equals-11', 1],
    ['V02', 'held-to-maturity-equals-128', 2],
    ['V02', 'investment-provisions-equal-229', 3],
    ['V04', 'inventories-equal-15', 4],
    ['V07', 'construction-equals-241', 5],
    ['V12', 'provisions-equal-352', 6],
  ] as const) {
    const c = (await form(`VN-B09-DNN-${v}`, END(2028))).checks.find(
      (x: Any) => x.id === id
    );
    t.deepEqual([c.ties, c.difference], [false, M(-off)], `${v}: ${id}`);
  }
  t.end();
});

test('V.6 has the printed form’s rows, each for the accountant', async (t) => {
  const f = await form('VN-B09-DNN-V06', {
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
  });
  t.deepEqual(
    f.lines
      .filter((l: Any) => /^6[ab]/.test(l.code))
      .map((l: Any) => [l.code, l.label.local, !!l.fill]),
    [
      ['6a', 'a) Bất động sản đầu tư cho thuê', false],
      ['6a1', '- Nguyên giá', true],
      ['6a2', '- Giá trị hao mòn lũy kế', true],
      ['6a3', '- Giá trị còn lại', true],
      ['6b', 'b) Bất động sản đầu tư nắm giữ chờ tăng giá', false],
      ['6b1', '- Nguyên giá', true],
      [
        '6b2',
        '- Giá trị hao mòn lũy kế của BĐSĐT cho thuê/TSCĐ chuyển sang BĐSĐT nắm giữ chờ tăng giá',
        true,
      ],
      ['6b3', '- Tổn thất do suy giảm giá trị', true],
      ['6b4', '- Giá trị còn lại', true],
    ]
  );
  t.end();
});

test('an account numbered unlike its parent is named, and fails its table’s check', async (t) => {
  const numbers = (await fyo.db.getAllRaw('Account', {
    fields: ['name', 'accountNumber', 'isGroup'],
  })) as { name: string; accountNumber: string; isGroup: number }[];
  const tables = ['V01', 'V02', 'V03', 'V04', 'V07', 'V08', 'V12'];
  const missed = async (v: string, year: number) => {
    const f = await form(`VN-B09-DNN-${v}`, END(year));
    return {
      unmapped: f.coverage.unmapped.map((a: Any) => a.accountNumber).sort(),
      leftOut: f.leftOut.map((a: Any) => [a.column, a.balance]),
    };
  };
  const before: Record<string, Any> = {};
  for (const v of tables) before[v] = await missed(v, 2027);
  t.deepEqual(
    tables.map((v) => [v, before[v].unmapped, before[v].leftOut]),
    [
      ['V01', ['118'], []],
      ['V02', ['128-9', '229-9'], []],
      ['V03', [], []],
      ['V04', ['158'], []],
      ['V07', ['241-9'], []],
      ['V08', [], []],
      ['V12', ['352-9'], []],
    ],
    'the chart’s own accounts: none named; the company’s that only a check reads: named'
  );
  for (const v of ['V05', 'V06', 'V13', 'VI'])
    t.deepEqual(
      (
        await form(`VN-B09-DNN-${v}`, {
          fromDate: '2027-01-01',
          toDate: '2027-12-31',
        })
      ).coverage.unmapped,
      [],
      `${v}: none named`
    );
  const made: [string, string, string][] = [
    ['900', '156', 'V04'],
    ['XD1', '241', 'V07'],
    ['T1', '112', 'V01'],
    ['DP1', '352', 'V12'],
    ['TT1', '242', 'V08'],
    ['PT1', '131', 'V03'],
  ];
  const groups = made.filter(
    ([, parent]) => numbers.find((a) => a.accountNumber === parent)?.isGroup
  );
  t.ok(groups.length >= 4, `parents that are groups: ${groups.length}`);
  let v = 1;
  for (const [code, parent, table] of groups) {
    const doc = fyo.doc.getNewDoc(ModelNameEnum.Account, {
      name: `${code} - Mẫu`,
      accountNumber: code,
      parentAccount: numbers.find((a) => a.accountNumber === parent)!.name,
      rootType: parent.startsWith('3') ? 'Liability' : 'Asset',
      isGroup: false,
    });
    await doc.sync();
    own.set(code, doc.name as string);
    await je('2029-03-01', [[code, v]]);
    const out = await missed(table, 2029);
    t.ok(out.unmapped.includes(code), `${table} names ${code}`);
    t.ok(
      out.leftOut.some(
        ([column, balance]: string[]) =>
          column === 'current' && balance === M(v)
      ),
      `${table}: its ${v} million is said to be left out`
    );
    v *= 2;
  }
  const failed = async (table: string, year: number) =>
    (await form(`VN-B09-DNN-${table}`, END(year))).checks
      .filter((c: Any) => !c.ties)
      .map((c: Any) => {
        const now = c.byColumn.find((x: Any) => x.column === 'current');
        return [
          c.id,
          now.difference,
          (now.leftOut ?? []).map((x: Any) => [x.account, x.balance]).sort(),
        ];
      });
  // The verifier's two cases; 158 and 241-9 (4 and 5 million, 2028) were
  // failing these checks already.
  const was = { V04: -4, V07: -5 };
  t.deepEqual(
    await failed('V04', 2029),
    [
      [
        'inventories-equal-15',
        M(was.V04 - 1),
        [
          [own.get('158'), M(4)],
          [own.get('900'), M(1)],
        ],
      ],
    ],
    '900 under 156: V.4 fails by its 1 million, and says why'
  );
  t.deepEqual(
    await failed('V07', 2029),
    [
      [
        'construction-equals-241',
        M(was.V07 - 2),
        [
          [own.get('241-9'), M(5)],
          [own.get('XD1'), M(2)],
        ],
      ],
    ],
    'XD1 under 241: V.7 fails by its 2 million, and says why'
  );
  t.deepEqual(
    (await failed('V01', 2029)).map(([id, difference]: string[]) => [
      id,
      difference,
    ]),
    [['cash-equals-11', M(-1 - 4)]],
    'T1 under 112: V.1 too'
  );
  // 158 and 241-9 go; 900 and XD1 alone, then 900 and 158 that cancel out.
  await je('2030-01-10', [
    ['158', -4],
    ['241-9', -5],
  ]);
  t.deepEqual(
    [await failed('V04', 2030), await failed('V07', 2030)],
    [
      [['inventories-equal-15', M(-1), [[own.get('900'), M(1)]]]],
      [['construction-equals-241', M(-2), [[own.get('XD1'), M(2)]]]],
    ],
    'each alone'
  );
  // On paper too: the CSV and the PDF, where the check is said to fail.
  const { csv } = await form('VN-B09-DNN-V07', { ...END(2030), format: 'csv' });
  t.ok(
    csv.includes(
      `Chưa có trong bảng này / Not in this table: ${own.get('XD1')},,,${M(
        2
      )},${M(2)}`
    ),
    'the CSV names XD1, with both columns'
  );
  const { model } = (
    await invokeAgentTool(fyo, 'print_statutory_form', {
      form: 'VN-B09-DNN-V07',
      ...END(2030),
    })
  ).result as Any;
  t.deepEqual(
    [/: khớp \/ ties/.test(model.checks[2]), model.checks.slice(0, 2)],
    [
      false,
      [
        `Chưa có trong bảng này / Not in this table: ${own.get(
          '241-9'
        )}, Đầu năm 5.000.000`,
        `Chưa có trong bảng này / Not in this table: ${own.get(
          'XD1'
        )}, Cuối năm 2.000.000; Đầu năm 2.000.000`,
      ],
    ],
    'the PDF names XD1 first, and does not say it ties'
  );
  // A movement table: the balance at each end, and what the year moved.
  const of211 = numbers.find((a) => a.accountNumber === '211')!;
  const machine = fyo.doc.getNewDoc(ModelNameEnum.Account, {
    name: 'M1 - Mẫu',
    accountNumber: 'M1',
    parentAccount: of211.name,
    rootType: 'Asset',
    isGroup: false,
  });
  await machine.sync();
  own.set('M1', machine.name as string);
  await je('2030-02-01', [['M1', 7]]);
  for (const [year, want] of [
    [
      2030,
      [
        [null, true],
        [M(7), false],
        [null, true],
        [M(7), false],
      ],
    ],
    [
      2031,
      [
        [M(7), false],
        [null, true],
        [null, true],
        [M(7), false],
      ],
    ],
  ] as const) {
    const v5 = await form('VN-B09-DNN-V05', {
      fromDate: `${year}-01-01`,
      toDate: `${year}-12-31`,
    });
    const cost = v5.checks.find((c: Any) => c.id === 'cost-equals-211');
    t.deepEqual(
      ['periodOpening', 'increase', 'decrease', 'periodClosing'].map((k) => [
        v5.leftOut.find((x: Any) => x.column === k)?.balance ?? null,
        cost.byColumn.find((x: Any) => x.column === k).ties,
      ]),
      want,
      `V.5 in ${year}: M1's 7 million, in the columns it belongs to`
    );
  }
  // A debt in a movement table: positive throughout, as the note's own rows.
  const loan = fyo.doc.getNewDoc(ModelNameEnum.Account, {
    name: 'L1 - Mẫu',
    accountNumber: 'L1',
    parentAccount: numbers.find((a) => a.accountNumber === '341')!.name,
    rootType: 'Liability',
    isGroup: false,
  });
  await loan.sync();
  own.set('L1', loan.name as string);
  await je('2030-03-01', [['L1', -16]]);
  await je('2031-03-01', [['L1', 6]]);
  const owed = async (year: number) =>
    (
      await form('VN-B09-DNN-V11', {
        fromDate: `${year}-01-01`,
        toDate: `${year}-12-31`,
      })
    ).leftOut.map((x: Any) => [x.column, x.balance]);
  t.deepEqual(
    [(await owed(2030)).sort(), (await owed(2031)).sort()],
    [
      [
        ['increase', M(16)],
        ['periodClosing', M(16)],
      ],
      [
        ['decrease', M(6)],
        ['periodClosing', M(10)],
        ['periodOpening', M(16)],
      ],
    ],
    'V.11: a loan of 16, then 6 paid back: 16 + 0 − 6 = 10'
  );
  // One of V.5's checks ties without M1: the warning is before the ticks.
  const v5paper = (
    await invokeAgentTool(fyo, 'print_statutory_form', {
      form: 'VN-B09-DNN-V05',
      fromDate: '2030-01-01',
      toDate: '2030-12-31',
    })
  ).result as Any;
  t.deepEqual(
    v5paper.model.checks.map((c: string) =>
      /^Chưa có trong bảng này/.test(c)
        ? 'missing'
        : /: khớp \/ ties$/.test(c)
        ? 'ties'
        : 'fails'
    ),
    ['missing', 'fails', 'ties'],
    'V.5 on paper: what is missing first'
  );
  await je('2031-01-10', [['158', -1]]);
  t.deepEqual(
    (await failed('V04', 2032)).map(([, difference, left]: Any) => [
      difference,
      left.length,
    ]),
    [[M(0), 2]],
    'two that cancel out: no difference, but the check does not tie'
  );
  t.end();
});

closeTestFyo(fyo, __filename);

test('the balance sheets say on which line loans made belong (#198)', (t) => {
  for (const [id, now, right] of [
    ['VN-B01a-DNN', '122', ['134']],
    ['VN-B01b-DNN', '123', ['133', '214']],
  ] as const) {
    const def = STATUTORY_FORMS.find((f) => f.id === id)!;
    const said =
      /Loans made \(kept in 1288\).*stays for your accountant\./.exec(
        def.statusNote ?? ''
      )?.[0];
    t.ok(said, `${id}: says it`);
    t.match(
      said ?? '',
      /12883 under 128 .*"cho vay" or "loan" in its name from the start .*journal entry, which a person approves/,
      `${id}: how to have Pacioli do it`
    );
    const lineOf = (code: string) => def.lines.find((l) => l.code === code)!;
    t.ok(said?.includes(`on line ${now}`), `${id}: where they are, ${now}`);
    t.match(lineOf(now).label.en, /Held-to-maturity|held-to-maturity/, now);
    for (const code of right) {
      t.ok(said?.includes(code), `${id}: where they belong, ${code}`);
      t.match(lineOf(code).label.en, /[Oo]ther .*receivables/, code);
    }
  }
  t.end();
});
