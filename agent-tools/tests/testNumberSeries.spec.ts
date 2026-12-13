/**
 * Number series (#9): read and set a document type's series. A change never
 * renames an existing document and never hands out a number again: not one
 * issued (even if its draft was discarded), not one a document already has,
 * not one another prefix produced ("JV-1" + "0001" = "JV-10001").
 */
import test from 'tape';
import { Doc } from 'fyo/model/doc';
import { dateFromISO } from '../money';
import { recordNumberSeriesDiscard } from 'models/numberSeriesDiscard';
import { withDbTransaction } from 'models/dbTransaction';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { handleViewRequest } from '../viewHttp';

const APPROVER_TOKEN = 'test-approver-token-series-0123456789';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const who = { agentId: 'series-agent', reason: 'number series test' };
let seq = 0;
const k = (label: string) => `series-${label}-${++seq}`;

async function call(
  tool: string,
  input: Record<string, unknown>
): Promise<Any> {
  return invokeAgentTool(fyo, tool, input);
}
async function run(tool: string, input: Record<string, unknown>): Promise<Any> {
  return (await call(tool, input)).result;
}
async function fails(
  tool: string,
  input: Record<string, unknown>
): Promise<AgentToolError> {
  try {
    await invokeAgentTool(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err;
    throw err;
  }
  throw new Error(`${tool} unexpectedly succeeded`);
}

let cash = '';
let expense = '';
test('setup: accounts', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  const leaf = async (filters: Record<string, unknown>) =>
    (
      (await fyo.db.getAllRaw('Account', {
        fields: ['name'],
        filters: { isGroup: false, ...filters },
        limit: 1,
      })) as { name: string }[]
    )[0].name;
  cash = await leaf({ accountType: 'Cash' });
  expense = await leaf({ rootType: 'Expense' });
  t.ok(cash && expense);
});

async function draftJE(label: string) {
  return (
    await run('create_draft_journal_entry', {
      idempotencyKey: k(label),
      ...who,
      date: '2026-06-01',
      lines: [
        { account: expense, debit: '1.00' },
        { account: cash, credit: '1.00' },
      ],
    })
  ).name as string;
}

async function seriesOf(schemaName: string, prefix: string) {
  const res = await run('get_number_series', { schemaName });
  return res.documentTypes[0].series.find((s: Any) => s.prefix === prefix);
}

async function allNames(schemaName: string) {
  return (
    (await fyo.db.getAllRaw(schemaName, {
      fields: ['name'],
      orderBy: 'name',
      order: 'asc',
    })) as { name: string }[]
  ).map((r) => r.name);
}

test('get_number_series: every document type, with its default', async (t) => {
  const res = await run('get_number_series', {});
  const types = res.documentTypes.map((d: Any) => d.schemaName);
  for (const s of [
    'SalesInvoice',
    'PurchaseInvoice',
    'Payment',
    'JournalEntry',
  ])
    t.ok(types.includes(s), s);
  const je = res.documentTypes.find(
    (d: Any) => d.schemaName === 'JournalEntry'
  );
  t.equal(je.defaultPrefix, 'JV-');
  const bad = await fails('get_number_series', { schemaName: 'Account' });
  t.equal(bad.code, 'VALIDATION_ERROR');
  t.equal(bad.details?.field, 'schemaName');
});

let first = '';
let second = '';
let third = '';
test('documents take numbers from the series; a discarded draft keeps its number used', async (t) => {
  first = await draftJE('je1');
  second = await draftJE('je2');
  third = await draftJE('je3');
  t.deepEqual([first, second, third], ['JV-1001', 'JV-1002', 'JV-1003']);
  const posted = await fyo.doc.getDoc('JournalEntry', first);
  await posted.submit();
  t.ok(posted.submitted, `${first} posted`);
  await run('discard_draft', {
    idempotencyKey: k('discard'),
    ...who,
    schemaName: 'JournalEntry',
    name: third,
  });
  t.notOk(await fyo.db.exists('JournalEntry', third), `${third} discarded`);

  const s = await seriesOf('JournalEntry', 'JV-');
  t.deepEqual(
    {
      lastIssued: s.lastIssued,
      nextNumber: s.nextNumber,
      nextName: s.nextName,
      minimumNextNumber: s.minimumNextNumber,
      documents: s.documents,
      padZeros: s.padZeros,
    },
    {
      lastIssued: 1003,
      nextNumber: 1004,
      nextName: 'JV-1004',
      minimumNextNumber: 1004,
      documents: 2,
      padZeros: 4,
    }
  );
});

test('#81: the series explains a discarded draft alongside its live numbers', async (t) => {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      // A missing route must fail at runtime on the issue's base, too.
      route: 'number-series-history' as never,
      query: {
        schemaName: 'JournalEntry',
        prefix: 'JV-',
        from: '2026-06-01',
        to: '2026-06-01',
      },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(out.status, 200, 'the owner can read the series');
  if (out.status !== 200) return;
  const rows = out.payload.numberSeriesHistory.numbers;
  t.deepEqual(
    rows.map((r: Any) => [r.name, r.number, r.status]),
    [
      [first, 1001, 'posted'],
      [second, 1002, 'draft'],
      [third, 1003, 'discarded'],
    ],
    'each issued number has an explanation'
  );
  const gone = rows[2];
  t.equal(gone.schemaName, 'JournalEntry');
  t.equal(gone.prefix, 'JV-');
  t.equal(gone.date, '2026-06-01');
  t.equal(gone.discarded.by, who.agentId);
  t.equal(gone.discarded.reason, who.reason);
  t.ok(Number.isFinite(Date.parse(gone.discarded.at)), 'discard time is kept');
  t.ok(gone.discarded.auditRecord, 'durable audit event');
  const callsBefore = await fyo.db.count('AgentToolCall');
  const params = {
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    from: '2026-06-01',
    to: '2026-06-01',
  };
  t.deepEqual(
    await run('get_number_series_history', params),
    out.payload.numberSeriesHistory,
    'agent and owner see the same history'
  );
  t.equal(
    await fyo.db.count('AgentToolCall'),
    callsBefore,
    'reading writes no action log'
  );
  t.deepEqual(
    (
      await run('get_number_series_history', {
        ...params,
        from: '2026-06-02',
        to: '2026-06-03',
      })
    ).numbers,
    [],
    'document date selects the range, not discard time'
  );
  for (const [input, field, code] of [
    [{ ...params, from: '2026-06-02' }, 'to', 'VALIDATION_ERROR'],
    [{ ...params, to: '2026-02-30' }, 'to', 'VALIDATION_ERROR'],
    [{ ...params, prefix: 'MISSING-' }, 'prefix', 'NOT_FOUND'],
    [{ ...params, schemaName: 'SalesInvoice' }, 'prefix', 'NOT_FOUND'],
  ] as const) {
    const err = await fails('get_number_series_history', input);
    t.deepEqual([err.code, err.details?.field], [code, field]);
  }
  t.notOk(await fyo.db.exists('JournalEntry', third), 'not a document');
  t.equal(
    await fyo.db.count('AccountingLedgerEntry', {
      filters: { referenceName: third },
    }),
    0,
    'nothing posted for the discarded number'
  );
});

test('set_number_series: a number already issued or used is refused', async (t) => {
  for (const n of [1, 1001, 1002, 1003]) {
    const err = await fails('set_number_series', {
      idempotencyKey: k(`low${n}`),
      ...who,
      schemaName: 'JournalEntry',
      prefix: 'JV-',
      nextNumber: n,
      setAsDefault: true,
    });
    t.equal(err.code, 'VALIDATION_ERROR', `${n} refused`);
    t.equal(err.details?.field, 'nextNumber');
    t.equal(err.details?.seriesCode, 'NUMBER_ALREADY_USED');
    t.equal(err.details?.minimumNextNumber, 1004);
  }
  t.equal(
    (await seriesOf('JournalEntry', 'JV-')).nextNumber,
    1004,
    'unchanged'
  );
});

test('set_number_series: move the next number up; nothing is renumbered', async (t) => {
  const before = await allNames('JournalEntry');
  const key = k('jump');
  const input = {
    idempotencyKey: key,
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    nextNumber: 2000,
    setAsDefault: true,
  };
  const res = await call('set_number_series', input);
  t.equal(res.result.changed, true);
  const s = res.result.series.find((x: Any) => x.prefix === 'JV-');
  t.deepEqual([s.nextNumber, s.nextName], [2000, 'JV-2000']);
  t.deepEqual(
    await allNames('JournalEntry'),
    before,
    'existing names unchanged'
  );
  t.equal(await draftJE('je2000'), 'JV-2000');

  const [record] = (await fyo.db.getAllRaw('AuditRecord', {
    fields: ['kind', 'source', 'before', 'after', 'note', 'referenceName'],
    filters: { targetType: 'NumberSeries', targetName: 'JV-' },
  })) as Record<string, string>[];
  t.equal(record.kind, 'NumberSeriesChanged');
  t.equal(record.referenceName, key);
  t.deepEqual(JSON.parse(record.before).series, {
    start: 1001,
    current: 1003,
    padZeros: 4,
  });
  t.deepEqual(JSON.parse(record.after).series, {
    start: 1001,
    current: 1999,
    padZeros: 4,
  });
  t.equal(record.note, 'set_number_series by series-agent: number series test');

  const replay = await call('set_number_series', input);
  t.equal(
    replay.idempotency.replayed,
    true,
    'same key: replayed, nothing changed'
  );
  const same = await run('set_number_series', {
    ...input,
    idempotencyKey: k('same'),
    nextNumber: 2001,
  });
  t.equal(same.changed, false, 'already next at 2001');
  t.equal(same.auditRecord, null);
});

test('set_number_series: a new series, made the default', async (t) => {
  const noNext = await fails('set_number_series', {
    idempotencyKey: k('nonext'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'GJ-2027-',
    setAsDefault: true,
  });
  t.equal(noNext.details?.field, 'nextNumber');
  t.equal(noNext.details?.seriesCode, 'SERIES_NEEDS_NEXT_NUMBER');

  const res = await run('set_number_series', {
    idempotencyKey: k('new'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'GJ-2027-',
    nextNumber: 1,
    padZeros: 5,
    setAsDefault: true,
  });
  t.equal(res.defaultPrefix, 'GJ-2027-');
  t.equal(await draftJE('gj1'), 'GJ-2027-00001');
  t.equal(await draftJE('gj2'), 'GJ-2027-00002');

  const pad = await fails('set_number_series', {
    idempotencyKey: k('pad'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'GJ-2027-',
    padZeros: 3,
    setAsDefault: true,
  });
  t.equal(pad.details?.field, 'padZeros');
  t.equal(pad.details?.seriesCode, 'SERIES_PAD_FIXED');

  // Back to JV- without moving its number.
  const back = await run('set_number_series', {
    idempotencyKey: k('back'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    setAsDefault: true,
  });
  t.equal(back.defaultPrefix, 'JV-');
  t.equal(await draftJE('jvback'), 'JV-2001');
});

test('set_number_series: a name another prefix produced is not handed out', async (t) => {
  // "JV-2" padded to 4 makes "JV-20001", which "JV-" reaches at 20001.
  await run('set_number_series', {
    idempotencyKey: k('jv2'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-2',
    nextNumber: 1,
    setAsDefault: true,
  });
  t.equal(await draftJE('jv2a'), 'JV-20001');
  const clash = await fails('set_number_series', {
    idempotencyKey: k('clash'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    nextNumber: 20001,
    setAsDefault: true,
  });
  t.equal(clash.details?.seriesCode, 'NUMBER_ALREADY_USED');
  t.equal(clash.details?.minimumNextNumber, 20002);
  t.match(clash.message, /JV-20001/);
  const ok = await run('set_number_series', {
    idempotencyKey: k('clashok'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    nextNumber: 20002,
    setAsDefault: true,
  });
  t.equal(ok.series.find((x: Any) => x.prefix === 'JV-').nextName, 'JV-20002');
  t.equal(await draftJE('jvafter'), 'JV-20002');

  // The other way round: JV-20002, just made by "JV-", is "JV-2" + "0002",
  // so "JV-2" may not go back to 2 either. JV-2001 ("JV-2" + "001") is not a
  // name "JV-2" makes with 4 digits, so it does not count.
  const jv2 = await seriesOf('JournalEntry', 'JV-2');
  t.equal(
    jv2.documents,
    2,
    'JV-20001 and JV-20002 are in the names JV-2 makes'
  );
  t.equal(jv2.minimumNextNumber, 3);
  const back2 = await fails('set_number_series', {
    idempotencyKey: k('jv2back'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-2',
    nextNumber: 2,
    setAsDefault: false,
  });
  t.equal(back2.details?.seriesCode, 'NUMBER_ALREADY_USED');
  t.match(back2.message, /JV-20002/);
});

test('set_number_series: refusals name the field', async (t) => {
  const other = await fails('set_number_series', {
    idempotencyKey: k('other'),
    ...who,
    schemaName: 'SalesInvoice',
    prefix: 'JV-',
    nextNumber: 50000,
    setAsDefault: false,
  });
  t.equal(other.code, 'CONFLICT');
  t.equal(other.details?.field, 'prefix');
  t.equal(other.details?.seriesCode, 'SERIES_OTHER_TYPE');
  for (const prefix of ['A/B-', 'X?', 'Y=', 'Z&', 'P%', 'B\\', '']) {
    const bad = await fails('set_number_series', {
      idempotencyKey: k('badprefix'),
      ...who,
      schemaName: 'JournalEntry',
      prefix,
      nextNumber: 1,
      setAsDefault: false,
    });
    t.equal(bad.details?.field, 'prefix', `"${prefix}" refused`);
  }
  const num = await fails('set_number_series', {
    idempotencyKey: k('numstr'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    nextNumber: '30000',
    setAsDefault: true,
  });
  t.equal(num.details?.field, 'nextNumber', 'a number as a string is refused');
  const flag = await fails('set_number_series', {
    idempotencyKey: k('noflag'),
    ...who,
    schemaName: 'JournalEntry',
    prefix: 'JV-',
    nextNumber: 30000,
  });
  t.equal(flag.details?.field, 'setAsDefault', 'setAsDefault is required');
});

test('a sales invoice takes the default set for its type', async (t) => {
  await run('set_number_series', {
    idempotencyKey: k('sinv'),
    ...who,
    schemaName: 'SalesInvoice',
    prefix: 'INV-A-',
    nextNumber: 7,
    padZeros: 3,
    setAsDefault: true,
  });
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: false, rootType: 'Income' },
      limit: 1,
    })) as { name: string }[]
  )[0].name;
  await run('create_party', {
    idempotencyKey: k('party'),
    ...who,
    name: 'Series Customer',
    role: 'Customer',
  });
  await run('create_item', {
    idempotencyKey: k('item'),
    ...who,
    name: 'Series Service',
    for: 'Both',
    itemType: 'Service',
    incomeAccount: income,
    expenseAccount: expense,
    tax: null,
  });
  const inv = await run('create_draft_sales_invoice', {
    idempotencyKey: k('inv'),
    ...who,
    party: 'Series Customer',
    date: '2026-06-02',
    items: [{ item: 'Series Service', quantity: 1, rate: '10.00', tax: null }],
  });
  t.equal(inv.name, 'INV-A-007');
});

test('/api/view/number-series', async (t) => {
  const out = (await handleViewRequest(
    {
      method: 'GET',
      route: 'number-series',
      query: { schemaName: 'JournalEntry' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(out.status, 200);
  const je = out.payload.numberSeries.documentTypes[0];
  t.equal(je.schemaName, 'JournalEntry');
  t.deepEqual(
    je.series.map((x: Any) => x.prefix),
    ['GJ-2027-', 'JV-', 'JV-2']
  );
  const bad = (await handleViewRequest(
    {
      method: 'GET',
      route: 'number-series',
      query: { schemaName: 'Nope' },
      headers: { authorization: `Bearer ${APPROVER_TOKEN}` },
    },
    { getFyo: () => fyo }
  )) as Any;
  t.equal(bad.status, 400);
  t.equal(bad.payload.details.field, 'schemaName');
});

test('#81: payment and credit-note cleanup explains each number the core changed after saving', async (t) => {
  const invoice = await fyo.doc.getDoc('SalesInvoice', 'INV-A-007');
  await invoice.submit();
  for (const [tool, schemaName, prefix] of [
    ['create_draft_payment', 'Payment', 'PAY-'],
    ['create_draft_credit_note', 'SalesInvoice', 'INV-A-'],
  ]) {
    const sync = Doc.prototype.sync;
    let name = '';
    Doc.prototype.sync = async function () {
      const out = await sync.call(this);
      if (this.schemaName === schemaName && !this.submitted && !name) {
        name = this.name!;
        // Simulate a core save that changed the requested date.
        await fyo.db.update(schemaName, { name, date: dateFromISO('2026-06-04') });
        fyo.doc.removeFromCache(schemaName, name);
      }
      return out;
    };
    let error: AgentToolError;
    const key = k('core-changed');
    try {
      error = await fails(tool, {
        idempotencyKey: key, ...who,
        invoiceType: 'SalesInvoice', invoice: invoice.name, date: '2026-06-03',
        ...(schemaName === 'Payment' ? { amount: '10.00', cashAccount: cash, paymentMethod: 'Cash' } : { returnReason: 'Goods returned (test)' }),
      });
    } finally {
      Doc.prototype.sync = sync;
    }
    t.equal(error!.code, 'BUSINESS_RULE_VIOLATION', `${tool}: changed save refused`);
    t.ok(name, 'a numbered draft was saved');
    t.notOk(await fyo.db.exists(schemaName, name), 'the changed draft was deleted');
    const events = await fyo.db.getAllRaw('AuditRecord', {
      fields: ['after', 'source', 'referenceName'],
      filters: { kind: 'NumberSeriesDiscarded', targetType: schemaName, targetName: name },
    });
    t.equal(events.length, 1, 'one event for the deleted number');
    t.deepEqual([events[0].source, events[0].referenceName], ['core_changed', key]);
    const history = await run('get_number_series_history', {
      schemaName, prefix, from: '2026-06-04', to: '2026-06-04',
    });
    const row = history.numbers.find((r: Any) => r.name === name);
    t.deepEqual([row.status, row.discarded.by, row.discarded.reason], ['discarded', who.agentId, 'the core changed the draft after saving']);
  }
});

test('#81: blank discard reasons have one representation', async (t) => {
  for (const reason of [null, '', '   ', '  duplicate  ']) {
    const name = await draftJE('blank-reason');
    const doc = await fyo.doc.getDoc('JournalEntry', name);
    await withDbTransaction(fyo, async () => {
      await recordNumberSeriesDiscard(doc, {
        by: 'cashier-test', reason, source: 'discard_till_sale',
        referenceType: 'TillSession', referenceName: 'synthetic-session',
      });
      await doc.delete();
    });
    const history = await run('get_number_series_history', {
      schemaName: 'JournalEntry', prefix: String(doc.numberSeries), from: '2026-06-01', to: '2026-06-01',
    });
    const row = history.numbers.find((r: Any) => r.name === name);
    t.equal(row.discarded.reason, reason?.trim() || null);
  }
});

test('#81 (core r88): a number discarded twice keeps both events; the first keeps its name', async (t) => {
  // As a number issued again would be (its series edited outside
  // set_number_series): the same name discarded a second time.
  const name = await draftJE('twice');
  const doc = await fyo.doc.getDoc('JournalEntry', name);
  for (const reason of ['first', 'second']) {
    await withDbTransaction(fyo, async () => {
      await recordNumberSeriesDiscard(doc, {
        by: 'cashier-test', reason, source: 'discard_till_sale',
        referenceType: 'TillSession', referenceName: 'synthetic-session',
      });
    });
  }
  await doc.delete();
  const events = await fyo.db.getAllRaw('AuditRecord', {
    fields: ['name', 'after'],
    filters: { kind: 'NumberSeriesDiscarded', targetName: name },
    orderBy: 'name',
    order: 'asc',
  });
  t.deepEqual(
    events.map((e: Any) => [e.name, JSON.parse(String(e.after)).reason]),
    [[`number-series-discard:JournalEntry:${name}`, 'first'], [`number-series-discard:JournalEntry:${name}:2`, 'second']],
    'two events: the plain name, then :2'
  );
  const history = await run('get_number_series_history', {
    schemaName: 'JournalEntry', prefix: String(doc.numberSeries), from: '2026-06-01', to: '2026-06-01',
  });
  t.deepEqual(
    history.numbers.filter((r: Any) => r.name === name).map((r: Any) => [r.status, r.discarded.reason, r.discarded.auditRecord]),
    [['discarded', 'first', `number-series-discard:JournalEntry:${name}`], ['discarded', 'second', `number-series-discard:JournalEntry:${name}:2`]],
    'the history lists both, in the order discarded'
  );
});

closeTestFyo(fyo, __filename);
