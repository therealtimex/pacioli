/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: accounts for VAT that got their numbers late. A refund of March's
 * 700,000 went to another account, so what stands on them isn't the credit of
 * the last return. [22] goes by the returns that are recorded, never by the
 * books; the return and the calendar say so where none is.
 * Synthetic company; every name and figure is made up.
 */
import { syncWithNumber } from 'models/baseModels/Account/numberChange';
import { withDbTransaction } from 'models/dbTransaction';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { recordApproverAction } from '../selfApproval';
import { GIVE_VAT_NUMBERS, vatNumbersGiven } from '../vat/numbersGiven';
import { setVatFiled, vatFiledPage } from '../vat/setVatFiled';
import {
  IN,
  MONTHS,
  OUT,
  post,
  TOKEN,
  unnumberedCompany,
} from './vatNumbers419';

type Any = any;
const fyo = getTestFyo();
const WHO = {
  approverId: 'Chủ',
  approverKind: 'human' as const,
  reason: 'the numbers of our VAT accounts',
};
const tokenBefore = process.env.PACIOLI_APPROVER_TOKEN;

const read = async (name: string, input: Any) =>
  (await invokeAgentTool(fyo, name, input)).result as Any;
/** [22], [24], [40] and [43], in thousands. */
const lines = async (period: string, more = {}) => {
  const { indicators } = await read('get_vat_return', { period, ...more });
  return ['22', '24', '40', '43'].map((id) => {
    const { value } = indicators.find((i: Any) => i.id === id);
    return value === null ? null : Number(value) / 1000;
  });
};
const issuesNow = async (): Promise<Any[]> =>
  (
    await read('get_tax_calendar', {
      asOf: '2026-11-05',
      horizon: '13weeks',
      vatFrequency: 'monthly',
    })
  ).issues;
const vat = async (vatFrequency = 'monthly'): Promise<Any[]> => {
  const r = await read('get_tax_calendar', {
    asOf: '2026-11-05',
    horizon: '13weeks',
    vatFrequency,
  });
  return [...r.obligations, ...r.credits, ...r.unknown].filter(
    (o: Any) => o.kind === 'VAT'
  );
};
const calendar = async (vatFrequency?: string) =>
  (await vat(vatFrequency))
    .map((o) => [
      o.id.replace('vn-vat-', ''),
      o.amount === null ? null : Number(o.amount) / 1000,
    ])
    .sort();
const file = (period: string, figures: Any, more: Any = {}) =>
  setVatFiled(
    fyo,
    {
      period,
      kind: 'first',
      filedOn: period === '2026-09' ? '2026-10-20' : '2026-07-20',
      figures,
      ...more,
    },
    WHO
  );
const UNDO = new Error('undone');

/** The act's order: the numbers, its own record, the return; then undone. */
const asGiven = async (
  { act = true, detail = {} }: { act?: boolean; detail?: Any },
  then: () => Promise<void>
) => {
  try {
    await withDbTransaction(fyo, async () => {
      for (const [name, number] of [
        [OUT, '33311'],
        [IN, '1331'],
      ])
        await syncWithNumber(await fyo.doc.getDoc('Account', name), number);
      if (act)
        await recordApproverAction(fyo, {
          action: GIVE_VAT_NUMBERS,
          ...WHO,
          detail,
        });
      await then();
      throw UNDO;
    });
  } catch (e) {
    if (e !== UNDO) throw e;
  }
};

test('setup: VAT on two accounts without a number', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  await unnumberedCompany(fyo);
  t.end();
});

test('the last act is the one with the highest number, not the last as text', async (t) => {
  try {
    await withDbTransaction(fyo, async () => {
      for (const [name, from] of [
        ['APA-10000', '2026-09-01'],
        ['APA-9999', '2026-07-01'],
      ])
        await fyo.doc
          .getNewDoc('ApproverAction', {
            ...WHO,
            name,
            action: GIVE_VAT_NUMBERS,
            detail: JSON.stringify({ firstReturnFrom: from }),
          })
          .sync();
      const given = await vatNumbersGiven(fyo);
      t.equal(given?.actionId, 'APA-10000');
      t.equal(given?.firstReturnFrom, '2026-09-01');
      throw UNDO;
    });
  } catch (e) {
    if (e !== UNDO) throw e;
  }
  t.equal(await vatNumbersGiven(fyo), null, 'undone');
  t.end();
});

test('without the act the books are read, as before', async (t) => {
  await asGiven({ act: false }, async () => {
    t.deepEqual(await lines('2026-07'), [700, 300, 0, 800], 'the return');
    t.deepEqual((await calendar())[0], ['2026-03', -700], 'the calendar');
    // Another act of the owner is in the history then.
    await file('2026-06', { '43': '50000' });
    t.deepEqual(await lines('2026-08'), [800, 300, 0, 900], 'August too');
  });
  t.end();
});

test('nothing recorded: no [22], [40] and [43], and one question', async (t) => {
  await asGiven({}, async () => {
    for (const month of MONTHS)
      t.deepEqual(await lines(month), [null, 300, null, null], month);
    const { indicators, notFilled, issues } = await read('get_vat_return', {
      period: '2026-08',
    });
    t.deepEqual(
      indicators.filter((i: Any) => i.value === null).map((i: Any) => i.id),
      ['22', '40a', '40', '41', '43'],
      'only the lines that go by the credit from before'
    );
    t.deepEqual(notFilled[0].ids, ['22', '40a', '40', '41', '43'], 'named');
    t.ok(notFilled[0].why.includes('return for 2026-07'), 'with the way on');
    t.deepEqual(issues, [], 'and nothing about the books’ [22]');
    t.deepEqual(await calendar(), [['2026-10', null]], 'asked once');
    t.deepEqual(
      await lines('2026-08', { carriedForwardIn: '50000' }),
      [50, 300, 0, 150],
      'stated, it is used'
    );
    try {
      await lines('2026-08', { refundRequested: '1000' });
      t.fail('a refund can’t be checked');
    } catch (e) {
      t.equal(
        (e as AgentToolError & Any).details.reason,
        'CREDIT_BEFORE_NOT_KNOWN',
        'a refund needs [22] too'
      );
    }
  });
  t.end();
});

test('the last return recorded: the next goes by it', async (t) => {
  await asGiven({}, async () => {
    await file('2026-06', { '43': '50000' });
    t.deepEqual(await lines('2026-07'), [50, 300, 0, 150], 'July');
    t.deepEqual(await lines('2026-08'), [null, 300, null, null], 'August not');
    const { issues } = await read('get_vat_return', { period: '2026-08' });
    t.deepEqual(issues, [], 'it isn’t said that its [22] is from the books');
    const told = (await issuesNow()).find(
      (x: Any) => x.code === 'FILED_RETURN_NOT_RECORDED'
    );
    t.match(told?.message, /\[22\] stays empty until that return is recorded/);
    t.doesNotMatch(told?.message, /from the books/);
    t.deepEqual(
      await calendar(),
      [
        ['2026-07', -150],
        ['2026-08', -250],
        ['2026-09', -350],
        ['2026-10', -450],
        ['2026-11', -450],
      ],
      'the calendar carries it on'
    );
  });
  await asGiven({}, async () => {
    await file('2026-Q2', { '43': '50000' });
    t.deepEqual(await lines('2026-Q3'), [50, 900, 0, 350], 'a quarter');
    t.deepEqual(
      await calendar('quarterly'),
      [
        ['2026-Q3', -350],
        ['2026-Q4', -450],
      ],
      'and its calendar'
    );
  });
  t.end();
});

test('the last return is one of the new form', async (t) => {
  await asGiven({}, async () => {
    const figures = { '40': '0', '43': '100000' };
    const beside = (await vatFiledPage(fyo, '2026-09')).now as Any;
    t.deepEqual(
      [beside.asks22, Number(beside.net)],
      [true, -100_000],
      'the page asks for [22], and says what comes without it'
    );
    try {
      await file('2026-09', figures, { shown: figures });
      t.fail('without [22]');
    } catch (e) {
      t.equal(
        (e as AgentToolError & Any).details.reason,
        'CREDIT_BEFORE_NOT_KNOWN',
        'refused without [22]'
      );
    }
    await file('2026-09', figures, { carriedForwardIn: '0', shown: figures });
    t.deepEqual(await lines('2026-10'), [100, 300, 0, 200], 'October');
    for (const month of MONTHS.slice(0, 2))
      t.deepEqual(await lines(month), [null, 300, null, null], month);
    t.deepEqual(await lines('2026-09'), [0, 300, 0, 100], 'itself, as given');
    t.deepEqual(
      await calendar(),
      [
        ['2026-09', -100],
        ['2026-10', -200],
        ['2026-11', -200],
      ],
      'nothing asked about the months before'
    );
    const again = (await vatFiledPage(fyo, '2026-09')).now as Any;
    t.notOk(again.asks22, 'a further return for it has its [22]');
    await file(
      '2026-09',
      { '40': '0', '43': '90000' },
      {
        kind: 'supplementary',
        record: 1,
        filedOn: '2026-11-01',
        shown: figures,
      }
    );
    t.deepEqual(await lines('2026-09'), [0, 300, 0, 100], 'and keeps it');
  });
  t.end();
});

test('the last return, and what its [38] was for (issue 403)', async (t) => {
  await asGiven({}, async () => {
    const figures = { '40': '0', '43': '105000', '38': '5000', '37': '0' };
    const answers = {
      '38': [{ of: 'else', period: '', way: 'favour', vat: '5000' }],
    };
    await file('2026-09', figures, {
      ...{ carriedForwardIn: '0', answers },
      shown: { '40': '0', '43': '105000' },
    });
    const page = (await vatFiledPage(fyo, '2026-09')) as Any;
    t.deepEqual(page.answers['38'], answers['38'], 'kept with it');
    t.deepEqual(await lines('2026-10'), [105, 300, 0, 205], 'October');
  });
  t.end();
});

test('never filed one: the first return starts from 0', async (t) => {
  await asGiven({ detail: { firstReturnFrom: '2026-07-01' } }, async () => {
    t.deepEqual(await lines('2026-07'), [0, 300, 0, 100], 'the first');
    t.deepEqual(await lines('2026-08'), [null, 300, null, null], 'the next');
    t.deepEqual(
      (await calendar()).slice(0, 2),
      [
        ['2026-07', -100],
        ['2026-08', -200],
      ],
      'the calendar starts there'
    );
    t.deepEqual(
      (await calendar()).pop(),
      ['before-first', null],
      'March’s VAT before it is named, without an amount'
    );
  });
  await asGiven({ detail: { firstReturnFrom: '2026-09-01' } }, async () => {
    const early = (await vat()).find((o) => o.id === 'vn-vat-before-first');
    t.deepEqual(
      [early.code, early.status, early.period],
      [
        'VAT_BEFORE_FIRST_RETURN',
        'notSized',
        { from: '2026-03-05', to: '2026-08-31' },
      ],
      'July and August too'
    );
    t.match(early.reason, /400,?000.* on sales, 1,?300,?000.* on purchases/);
    t.equal(early.date.used, null, 'March’s last day isn’t held');
    t.match(early.date.reason, /before 1 July 2026.* take it as late/);
    const own = { '40': '0', '43': '100000' };
    await file('2026-08', own, {
      carriedForwardIn: '0',
      shown: own,
      filedOn: '2026-09-20',
    });
    const rest = (await vat()).find((o) => o.id === 'vn-vat-before-first');
    t.deepEqual(
      rest?.period,
      { from: '2026-03-05', to: '2026-07-31' },
      'August is recorded: July is still in it'
    );
    t.match(
      rest.reason,
      /no VAT return is recorded as filed before .*2026-08-01/
    );
    t.match(rest.reason, /200,?000.* on sales, 1,?000,?000.* on purchases/);
  });
  await asGiven({ detail: { firstReturnFrom: '2026-01-01' } }, async () => {
    t.notOk(
      (await vat()).some((o) => o.id === 'vn-vat-before-first'),
      'nothing before it, nothing said'
    );
  });
  t.end();
});

// These change documents, so they are the last ones.
test('VAT before the first return: a sum of 0 doesn’t hide it', async (t) => {
  await asGiven({ detail: { firstReturnFrom: '2026-03-01' } }, async () => {
    const sale = await post(fyo, true, '2026-01-10', 90_000);
    const note = await (
      (await fyo.doc.getDoc('SalesInvoice', sale)) as Any
    ).getReturnDoc();
    note.date = parseCalendarDate('2026-02-10');
    note.returnReason = 'Wrong price';
    await note.sync();
    await note.submit();
    const early = (await vat()).find((o) => o.id === 'vn-vat-before-first');
    t.deepEqual(early?.period, { from: '2026-01-10', to: '2026-02-28' });
    t.match(early?.reason, /: 0.00 on sales, 0.00 on purchases/);
  });
  t.end();
});

test('its date is the first deadline, not the last', async (t) => {
  await asGiven({ detail: { firstReturnFrom: '2026-10-01' } }, async () => {
    const [march] = await fyo.db.getAllRaw('PurchaseInvoice', {
      fields: ['name'],
      orderBy: 'date',
      order: 'asc',
      limit: 1,
    });
    await (
      await fyo.doc.getDoc('PurchaseInvoice', march.name as string)
    ).cancel();
    for (const [often, day] of [
      ['monthly', '2026-08-20'],
      ['quarterly', '2026-11-02'],
    ]) {
      const early = (await vat(often)).find(
        (o) => o.id === 'vn-vat-before-first'
      );
      t.deepEqual(
        [early?.period, early?.date.used],
        [{ from: '2026-07-10', to: '2026-09-30' }, day],
        often
      );
    }
  });
  t.end();
});

test('teardown', (t) => {
  if (tokenBefore === undefined) delete process.env.PACIOLI_APPROVER_TOKEN;
  else process.env.PACIOLI_APPROVER_TOKEN = tokenBefore;
  t.end();
});
closeTestFyo(fyo, __filename);
