/**
 * An older company file was put back, and its next invoices get numbers that
 * other sales had. The provider holds those sales' e-invoices under the same
 * ids. "Put back" here is a transaction undone: the books and their numbers
 * are what they were, the provider keeps what it issued. Synthetic names only.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { getAccountByCode } from 'models/baseModels/Account/accountCode';
import { withDbTransaction } from 'models/dbTransaction';
import { assertCancellableEInvoice } from 'models/einvoice/einvoiceBlock';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { Version } from 'utils/version';
import { handleApprovalsRequest } from '../approverHttp';
import { conformanceRequest } from '../einvoice/conformance';
import { FakeEInvoiceProvider } from '../einvoice/fakeProvider';
import {
  holdIssue,
  issueOf,
  listIssues,
  otherInvoiceOf,
  retryIssue,
  runWorker,
  sweep,
  WorkerDeps,
} from '../einvoice/issues';
import type { HeldInvoice, IssueRequest } from '../einvoice/provider';
import { compareHeld } from '../einvoice/sameInvoice';
import { invokeAgentTool } from '../invoke';
import { OTHER_EINVOICE_NEED } from '../needVersion';
import { approvalsPostingGate } from '../postingGate';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const TOKEN = 'test-approver-token-other-sale-0123456789';
const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

const CREDS = { username: '0109999999-os', password: 'fake-pass-OTHERSALE-01' };
const owner = {
  approverId: 'Example Owner',
  approverKind: 'human',
  reason: 'looked at it',
};
let fake = new FakeEInvoiceProvider(CREDS);
let creds: typeof CREDS | null = CREDS;
const deps: WorkerDeps = {
  enqueue: (fn) => fn(),
  provider: (id) => (id === 'fake' ? fake : null),
  credentials: () => creds,
  timeoutMs: 150,
};

const ITEM = 'Dịch vụ mẫu';
const AN = 'Công ty An Phát Mẫu';
const BINH = 'Công ty Bình Minh Mẫu';
const CHI = 'Công ty Chi Lăng Mẫu';
/** No tax code: a person. */
const GUEST = 'Khách Lẻ Mẫu';

let seq = 0;
const who = { agentId: 'einvoice-agent', reason: 'synthetic sale' };
const run = async (tool: string, input: object): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `other-sale-${++seq}`,
      ...who,
      ...input,
    })
  ).result;

async function sale(party: string, rate = '1500000', date = '2026-03-02') {
  const { name } = await run('create_draft_sales_invoice', {
    party,
    date,
    items: [{ item: ITEM, quantity: 2, rate, tax: 'VAT-10-OUT' }],
  });
  const doc = { schemaName: 'SalesInvoice', name };
  const { approval } = await run('request_approval', doc);
  const { status, payload } = await handleApprovalsRequest(
    {
      method: 'POST',
      id: approval.id,
      action: 'decide',
      body: {
        decision: 'approve',
        approverId: 'human-1',
        approverKind: 'human',
        reason: 'checked',
      },
      headers: { authorization: `Bearer ${TOKEN}` },
    },
    { getFyo: () => fyo }
  );
  if (status !== 200) throw new Error(JSON.stringify(payload));
  await run('submit_document', doc);
  return name as string;
}

const work = async () => {
  await sweep(fyo);
  await runWorker(fyo, deps);
};
const again = async (invoice: string) => {
  await retryIssue(fyo, invoice, owner);
  await runWorker(fyo, deps);
};
const states = async (...invoices: string[]) =>
  Promise.all(invoices.map(async (i) => (await issueOf(fyo, i))!.status));
const cancellable = async (invoice: string) =>
  assertCancellableEInvoice(
    await fyo.doc.getDoc(ModelNameEnum.SalesInvoice, invoice)
  ).then(
    () => true,
    () => false
  );
const status = async (invoice?: string) =>
  (
    await invokeAgentTool(
      fyo,
      'get_einvoice_status',
      invoice ? { invoice } : {}
    )
  ).result as Any;
const needed = async () =>
  (
    await fyo.db.getSingleValues({
      fieldname: MIN_APP_VERSION,
      parent: ModelNameEnum.SystemSettings,
    })
  )[0]?.value ?? null;

class PutBack extends Error {}
/** `fn` happens, and then the books from before it are put back. */
const putBackAfter = (fn: () => Promise<void>) =>
  withDbTransaction(fyo, async () => {
    await fn();
    throw new PutBack();
  }).catch((e) => {
    if (!(e instanceof PutBack)) throw e;
  });

/** Each case starts from the same books and an empty provider of its own. */
const inBooks = (
  name: string,
  fn: (t: test.Test) => Promise<void>,
  dedupe = true
) =>
  test(name, async (t) => {
    fake = new FakeEInvoiceProvider(CREDS);
    fake.dedupe = dedupe;
    creds = CREDS;
    await putBackAfter(() => fn(t));
  });

test('setup: three customers with a tax code, one without, e-invoicing on', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const taxIds: Record<string, string | null> = {
    [AN]: '0312345678',
    [BINH]: '0312345679',
    [CHI]: '0312345680',
    [GUEST]: null,
  };
  for (const name of [AN, BINH, CHI, GUEST]) {
    await run('create_party', { name, role: 'Customer' });
    const party = await fyo.doc.getDoc('Party', name);
    await party.setAndSync({
      defaultAccount: (await getAccountByCode(fyo, '131'))!.name,
      taxId: taxIds[name],
    });
  }
  await run('create_item', {
    name: ITEM,
    for: 'Sales',
    itemType: 'Service',
    incomeAccount: accountName('5113-05'),
    expenseAccount: accountName('64227'),
    tax: null,
    rate: '1500000',
  });
  await fyo.singles.AccountingSettings!.setAndSync({
    einvoiceProvider: 'fake',
    einvoiceEnvironment: 'sandbox',
    einvoiceTemplate: '1',
    einvoiceSeries: 'C26TAA',
    einvoiceFrom: new Date('2026-01-01'),
  } as never);
  t.pass('ready');
});

const held = (r: IssueRequest): HeldInvoice => ({
  buyerName: r.buyer.name,
  buyerTaxId: r.buyer.taxId,
  issueDate: r.issueDate,
  currency: r.currency,
  total: r.totals.total,
  vat: r.totals.vat,
  lines: r.lines,
  adjusts: r.original ?? null,
});

test('the comparison: one thing differs at a time', (t) => {
  const r = conformanceRequest('original');
  const h = held(r);
  const [l] = r.lines;
  const said = (more: HeldInvoice, req = r) => {
    const c = compareHeld(req, { ...held(req), ...more });
    return c.rows.filter((x) => !x.same).map((x) => x.what);
  };
  t.deepEqual(said({}), []);
  t.ok(compareHeld(r, h).enough);
  t.deepEqual(said({ buyerTaxId: '0100000003' }), ['buyerTaxId'], 'tax code');
  t.deepEqual(said({ buyerTaxId: '0100000002-001' }), ['buyerTaxId'], 'branch');
  t.deepEqual(said({ buyerTaxId: null }), ['buyerTaxId'], 'only the books');
  const person = { ...r, buyer: { ...r.buyer, taxId: null } };
  t.deepEqual(said({ buyerTaxId: '0100000002' }, person), ['buyerTaxId']);
  t.deepEqual(said({ buyerName: 'Another' }, person), ['buyerName'], 'name');
  t.deepEqual(said({ issueDate: '2026-07-16' }), ['date']);
  t.deepEqual(said({ currency: 'USD' }), ['currency']);
  t.deepEqual(said({ total: '3300001.00' }), ['total']);
  t.deepEqual(said({ total: '-3300000.00' }), ['total'], 'the sign');
  t.deepEqual(said({ vat: '244444.00' }), ['vat'], 'the same total at 8%');
  t.deepEqual(said({ lines: [l, l] }), ['lines'], 'one more line');
  t.deepEqual(said({ lines: [{ ...l, name: 'Other goods' }] }), ['lines']);
  t.deepEqual(said({ lines: [{ ...l, quantity: 3 }] }), ['lines']);
  const note = conformanceRequest('adjusting', {
    series: 'C26TMK',
    number: '0000001',
    authorityCode: null,
  });
  t.ok(compareHeld(note, held(note)).enough);
  t.deepEqual(
    said({ adjusts: { series: 'C26TMK', number: '0000002' } }, note),
    ['adjusts']
  );
  t.deepEqual(said({ adjusts: null }, note), ['adjusts']);
  for (const [series, number] of [
    ['C26TMK', '1'],
    ['c26 tmk', '00000001'],
    ['1C26TMK', '0000001'],
  ])
    t.deepEqual(said({ adjusts: { series, number } }, note), [], series);
  for (const [series, number] of [
    ['C26TMK', '10'],
    ['C25TMK', '1'],
  ])
    t.deepEqual(said({ adjusts: { series, number } }, note), ['adjusts']);

  t.deepEqual(
    said({
      buyerName: 'CTCP Khách Mẫu',
      buyerTaxId: '0100 000 002',
      total: '3300000',
      vat: '300000.0',
      lines: [{ ...l, amount: '3000000' }],
    }),
    [],
    'the same, written another way'
  );
  t.deepEqual(
    said(
      { buyerName: `  ${r.buyer.name.toUpperCase().normalize('NFD')} ` },
      person
    ),
    [],
    'a name with other capitals, spaces and accents put together otherwise'
  );
  const two = { ...r, lines: [l, { ...l, name: 'Second' }] };
  t.deepEqual(
    said({ lines: [two.lines[1], l] }, two),
    [],
    'lines turned round'
  );

  const enough = (req: IssueRequest, ...without: (keyof HeldInvoice)[]) => {
    const some = held(req);
    for (const k of without) delete some[k];
    return compareHeld(req, some).enough;
  };
  t.ok(enough(r, 'vat', 'lines', 'buyerName', 'adjusts'), 'with a tax code');
  t.notOk(enough(r, 'issueDate'));
  t.notOk(enough(r, 'currency'));
  t.notOk(enough(r, 'total'));
  t.ok(enough(person, 'vat'));
  t.notOk(enough(person, 'lines'), 'no tax code: the lines are needed');
  t.notOk(enough(person, 'buyerName'));
  t.notOk(enough(note, 'adjusts'));
  t.notOk(compareHeld(r, undefined).enough, 'nothing told');
  t.notOk(compareHeld(r, null).differs);
  t.end();
});

for (const dedupe of [true, false]) {
  const which = dedupe ? '' : ' (a provider that issues the same id twice)';
  inBooks(
    `entered again in the same order: the same e-invoices, none more${which}`,
    async (t) => {
      const enter = async () => [
        await sale(AN),
        await sale(BINH, '2000000'),
        await sale(GUEST, '900000'),
      ];
      let before: string[] = [];
      await putBackAfter(async () => {
        before = await enter();
        await work();
      });
      t.equal(fake.issued.length, 3);
      const now = await enter();
      t.deepEqual(now, before, 'the numbers are used again');
      await work();
      const recs = await listIssues(fyo);
      t.deepEqual(
        recs.map((r) => [r.status, r.number, r.attempts]),
        fake.issued.map((i) => ['issued', i.number, 0])
      );
      t.equal(fake.issued.length, 3);
      t.equal((await status()).stopped, null);
      await work();
      const next = await sale(CHI);
      await work();
      t.deepEqual(await states(next), ['issued'], 'and the next one is sent');
    },
    dedupe
  );

  inBooks(
    `the other way round: nothing is issued, nothing is sent${which}`,
    async (t) => {
      await putBackAfter(async () => {
        await sale(AN);
        await sale(BINH, '2000000');
        await sale(CHI);
        await work();
      });
      const sent = fake.sends.length;
      const wanted = await needed();
      const [first, second, third] = [
        await sale(BINH, '2000000'),
        await sale(AN),
        await sale(CHI),
      ];
      await work();
      t.deepEqual(await states(first, second, third), [
        'unknown',
        'queued',
        'queued',
      ]);
      t.deepEqual([fake.issued.length, fake.sends.length], [3, sent]);
      const rec = (await issueOf(fyo, first))!;
      t.equal(rec.errorCode, 'PACIOLI_OTHER_INVOICE');
      t.deepEqual([rec.series, rec.number], [null, null], 'not its own number');
      t.deepEqual(
        otherInvoiceOf(rec)!.rows.map((r) => [r.what, r.same]),
        [
          ['buyerTaxId', false],
          ['buyerName', false],
          ['date', true],
          ['currency', true],
          ['total', false],
          ['vat', false],
          ['lines', false],
          ['adjusts', true],
        ]
      );
      const said = await status(second);
      t.deepEqual(said.stopped.invoices, [first], 'said with every answer');
      t.equal(said.otherInvoice, null);
      const one = await status(first);
      t.equal(one.otherInvoice.number, fake.issued[0].number);
      t.deepEqual((await status()).stopped, one.stopped);

      t.notOk(await cancellable(first), "can't be cancelled as never issued");
      t.notEqual(await needed(), wanted, 'an older Pacioli would issue it');
      const later = await sale(GUEST);
      await work();
      await again(first);
      t.deepEqual(await states(first, second, third, later), [
        'unknown',
        'queued',
        'queued',
        'queued',
      ]);
      t.deepEqual([fake.issued.length, fake.sends.length], [3, sent]);
    },
    dedupe
  );

  inBooks(
    `a new sale entered first: the others wait too${which}`,
    async (t) => {
      await putBackAfter(async () => {
        await sale(AN);
        await sale(BINH, '2000000');
        await work();
      });
      const all = [
        await sale(CHI, '700000'),
        await sale(AN),
        // Under a number that the provider doesn't know.
        await sale(BINH, '2000000'),
      ];
      await work();
      t.deepEqual(await states(...all), ['unknown', 'queued', 'queued']);
      t.deepEqual(
        fake.issued.map((i) => i.request.buyer.name),
        [AN, BINH],
        'never a second one for a sale'
      );
    },
    dedupe
  );
}

inBooks('the question outlives a timeout, a stop and a hold', async (t) => {
  await putBackAfter(async () => {
    await sale(AN);
    await work();
  });
  const first = await sale(BINH);
  const second = await sale(CHI);
  await work();
  const sent = fake.sends.length;
  const still = async (how: string) => {
    t.deepEqual(await states(first, second), ['unknown', 'queued'], how);
    t.ok(otherInvoiceOf((await issueOf(fyo, first))!), how);
    t.deepEqual([fake.issued.length, fake.sends.length], [1, sent], how);
    t.notOk(await cancellable(first), how);
  };
  await still('at first');

  fake.scriptLookup('down');
  await again(first);
  t.equal((await issueOf(fyo, first))!.errorCode, 'UNKNOWN', 'written over');
  await still('the provider is down');

  await retryIssue(fyo, first, owner);
  const rec = (await issueOf(fyo, first))!;
  const doc = await fyo.doc.getDoc(ModelNameEnum.EInvoiceIssue, rec.name);
  await doc.setAndSync({ status: 'sending' } as never);
  await runWorker(fyo, deps);
  t.equal((await issueOf(fyo, first))!.events.at(-1)?.event, 'interrupted');
  await still('Pacioli stopped');
  await again(first);
  await still('and asked again');

  await holdIssue(fyo, (await issueOf(fyo, first))!);
  await runWorker(fyo, deps);
  t.deepEqual(await states(first, second), ['held', 'queued'], 'held');
  await again(first);
  await still('released');

  creds = null;
  await again(first);
  await still('no account');
  creds = { ...CREDS, password: 'another' };
  await again(first);
  await still('a wrong account');
  creds = CREDS;

  fake.invoices.clear();
  await again(first);
  await still('the provider finds none any more');
});

inBooks('found only after "I have it already": compared too', async (t) => {
  await putBackAfter(async () => {
    await sale(AN);
    await work();
  });
  const first = await sale(BINH);
  fake.scriptLookup('none');
  await work();
  t.equal(fake.sends.length, 2, 'it was sent, and refused as a duplicate');
  t.deepEqual(await states(first), ['unknown']);
  t.ok(otherInvoiceOf((await issueOf(fyo, first))!));
  t.equal(fake.issued.length, 1);
});

inBooks('told too little: asked, unless this file sent it', async (t) => {
  fake.tells = () => undefined;
  const lost = await sale(AN);
  fake.script('timeout-after');
  await work();
  t.deepEqual(await states(lost), ['unknown']);
  await again(lost);
  t.deepEqual(await states(lost), ['issued'], 'sent from here: its own');

  await putBackAfter(async () => {
    await sale(BINH);
    await work();
  });
  const same = await sale(BINH);
  await work();
  const other = otherInvoiceOf((await issueOf(fyo, same))!)!;
  t.deepEqual([other.rows, other.tooLittle], [[], true]);
  t.equal(fake.issued.length, 2);

  fake.tells = (h) => h;
  await again(same);
  t.deepEqual(await states(same), ['issued'], 'told more: it is this one');
  t.equal((await status()).stopped, null, 'and the sending goes on');
});

inBooks('sent from here, but the provider holds another', async (t) => {
  const lost = await sale(AN);
  fake.script('timeout-after');
  await work();
  fake.tells = (h) => ({ ...h, total: '1.00' });
  await again(lost);
  t.deepEqual(await states(lost), ['unknown']);
  t.deepEqual((await status()).stopped.invoices, [lost]);
});

inBooks('a lost answer, then a lookup refused: not "refused"', async (t) => {
  const lost = await sale(AN);
  fake.script('timeout-after');
  await work();
  for (const c of [{ ...CREDS, password: 'another' }, null]) {
    creds = c;
    await again(lost);
    t.deepEqual(await states(lost), ['unknown'], 'it may be issued');
    t.notOk(await cancellable(lost));
  }
  creds = CREDS;
  await again(lost);
  t.deepEqual(await states(lost), ['issued']);

  const no = await sale(BINH);
  fake.script('refused:BUYER');
  await work();
  creds = null;
  await again(no);
  t.deepEqual(await states(no), ['refused'], 'refused by the provider before');
  t.ok(await cancellable(no));
});

inBooks("the provider's words are kept without the account", async (t) => {
  await putBackAfter(async () => {
    await sale(AN);
    await work();
  });
  fake.tells = (h) => ({ ...h, buyerName: `for ${CREDS.password}` });
  const name = await sale(BINH);
  await work();
  const text = JSON.stringify(await status(name));
  t.ok(text.includes('for ***'));
  t.notOk(text.includes(CREDS.password));
});

inBooks(
  'a batch, the new sale dated later: asked about all first',
  async (t) => {
    await putBackAfter(async () => {
      await sale(AN);
      await work();
    });
    const later = await sale(CHI, '700000', '2026-03-05');
    const old = await sale(AN);
    await work();
    t.deepEqual(await states(later, old), ['unknown', 'queued']);
    t.deepEqual((await status()).stopped.invoices, [later]);
    t.equal(fake.issued.length, 1);
  }
);

inBooks('no answer about the first: the next one waits, too', async (t) => {
  await putBackAfter(async () => {
    await sale(AN);
    await work();
  });
  const first = await sale(CHI, '700000');
  const old = await sale(AN);
  fake.scriptLookup('down');
  await work();
  t.equal(fake.issued.length, 1, 'nothing sent');
  await work();
  await work();
  t.deepEqual(await states(first, old), ['unknown', 'queued']);
  t.equal(fake.issued.length, 1);
});

inBooks(
  'a wrong account for a while: what it refused is asked first',
  async (t) => {
    await putBackAfter(async () => {
      await sale(AN);
      await work();
    });
    creds = { ...CREDS, password: 'wrong' };
    const first = await sale(CHI, '700000');
    await work();
    t.deepEqual(await states(first), ['refused']);
    const old = await sale(AN);
    await work();
    t.deepEqual(await states(first, old), ['refused', 'refused']);
    const said = (await issueOf(fyo, old))!;
    t.equal(said.errorCode, 'AUTH');
    t.ok(said.errorMessage!.includes(first), 'which one was asked about');
    creds = CREDS;
    await again(old);
    t.deepEqual(await states(first, old), ['unknown', 'queued']);
    t.equal(fake.issued.length, 1);
  }
);

inBooks('posted while the provider is asked about another', async (t) => {
  await putBackAfter(async () => {
    await sale(GUEST);
    await sale(BINH);
    await work();
    fake.invoices.delete((await listIssues(fyo))[0].clientRef);
  });
  // The provider has nothing under this number; under the next one it has.
  const now = await sale(AN);
  const real = fake.lookup.bind(fake);
  let next = '';
  fake.lookup = async (...a) => {
    const o = await real(...a);
    if (!next) {
      next = await sale(CHI, '700000');
      await sweep(fyo);
    }
    return o;
  };
  const { timeoutMs } = deps;
  deps.timeoutMs = 20_000;
  await work();
  deps.timeoutMs = timeoutMs;
  t.deepEqual(await states(now, next), ['queued', 'unknown']);
  t.equal(fake.issued.length, 2, 'nothing sent');
});

inBooks('an ordinary outage: it waits, and is sent by itself', async (t) => {
  const [a, b] = [await sale(AN), await sale(BINH)];
  fake.scriptLookup('down', 'down', 'down');
  const seen = [];
  for (let i = 0; i < 3; i++) {
    await work();
    const [rec, next] = [(await issueOf(fyo, a))!, (await issueOf(fyo, b))!];
    seen.push([rec.status, rec.errorCode, rec.events.length, next.status]);
  }
  t.deepEqual(
    seen,
    seen.map(() => ['queued', 'PACIOLI_NO_ANSWER', 2, 'queued']),
    'one event, however often'
  );
  t.match((await issueOf(fyo, a))!.errorMessage!, /Nothing was sent/);
  t.equal(fake.sends.length, 0);
  await work();
  t.deepEqual(await states(a, b), ['issued', 'issued']);
  t.equal((await issueOf(fyo, a))!.errorCode, null);
  t.equal(fake.issued.length, 2);
});

inBooks('one invoice, a silent provider: asked once a round', async (t) => {
  const name = await sale(AN);
  const real = fake.lookup.bind(fake);
  let asked = 0;
  fake.lookup = (...a) => {
    asked++;
    return real(...a);
  };
  fake.scriptLookup('down', 'down', 'down');
  for (const round of [1, 2, 3]) {
    await work();
    t.deepEqual([asked, await states(name)], [round, ['queued']]);
  }
  await work();
  t.deepEqual(await states(name), ['issued']);
});

inBooks(
  'marked as a copy between any two steps: no call after it',
  async (t) => {
    await sale(AN);
    await sale(BINH);
    await sweep(fyo);
    const mark = (companyCopy: string) =>
      fyo.db.update(ModelNameEnum.SystemSettings, { companyCopy });
    let calls = 0;
    for (let at = 1; at < 40; at++) {
      let steps = 0;
      let [before, after] = [0, 0];
      fake = new FakeEInvoiceProvider(CREDS).script('ok-code-later');
      for (const what of ['lookup', 'issue', 'authorityCode'] as const) {
        const real = (fake[what] as Any).bind(fake);
        (fake as Any)[what] = (...a: Any[]) => {
          if (steps < at) before++;
          else after++;
          return real(...a);
        };
      }
      await putBackAfter(async () => {
        await runWorker(fyo, {
          ...deps,
          enqueue: async (fn) => {
            // One that can't be read counts as well.
            if (++steps === at) await mark('{"id":');
            return fn();
          },
        });
      });
      if (after) t.fail(`marked before step ${at}: ${after} calls`);
      if (steps < at) {
        t.ok(before > 5, `all ${at - 1} steps tried, ${before} calls`);
        return;
      }
      calls = Math.max(calls, before);
    }
    t.fail(`never ended (${calls} calls)`);
  }
);

inBooks('a retry while it is asked about keeps its event', async (t) => {
  creds = { ...CREDS, password: 'wrong' };
  const refused = await sale(AN);
  await work();
  creds = CREDS;
  const next = await sale(BINH);
  const real = fake.lookup.bind(fake);
  let retried = false;
  fake.lookup = async (...a) => {
    const o = await real(...a);
    if (!retried) {
      retried = true;
      await retryIssue(fyo, refused, owner);
    }
    return o;
  };
  await work();
  t.deepEqual(await states(refused, next), ['issued', 'issued']);
  const events = (await issueOf(fyo, refused))!.events.map((e) => e.event);
  t.ok(events.includes('retry'), events.join(', '));
});

test('the release that asks is the one an older Pacioli is refused for', (t) => {
  const releases = fs
    .readFileSync(path.join(__dirname, '../../CHANGELOG.md'), 'utf8')
    .split(/^## v/m)
    .slice(1)
    .map((text) => ({ version: text.split(' ')[0], text }));
  const first = releases
    .filter((r) => /compares before it takes an e-invoice/i.test(r.text))
    .at(-1)?.version;
  if (first) t.equal(first, OTHER_EINVOICE_NEED);
  else
    t.notOk(
      releases.find((r) => !Version.gt(OTHER_EINVOICE_NEED, r.version)),
      `${OTHER_EINVOICE_NEED} isn't out without it (running ${RUNNING})`
    );
  t.end();
});

const filesIn = (dir: string): string[] =>
  fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => !['node_modules', 'tests'].includes(e.name))
    .flatMap((e) =>
      e.isDirectory()
        ? filesIn(path.join(dir, e.name))
        : [path.join(dir, e.name)]
    );

/**
 * There is no way yet to answer the question: that needs a search at the
 * provider under the other numbers. Before the first real provider is
 * installed it has to be there (team: part B), and this case changed.
 */
test("no provider is installed but the tests' own", (t) => {
  const root = path.join(__dirname, '../..');
  const files = ['agent-tools', 'server', 'local-app', 'main', 'src']
    .map((d) => path.join(root, d))
    .filter((d) => fs.existsSync(d))
    .flatMap(filesIn)
    .filter((f) => /\.(ts|js|mjs)$/.test(f));
  t.ok(files.length > 100);
  const having = (what: RegExp) =>
    files
      .filter((f) => what.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f))
      .sort();
  t.deepEqual(having(/implements EInvoiceProvider/), [
    'agent-tools/einvoice/fakeProvider.ts',
    'agent-tools/einvoice/jsonHttpProvider.ts',
  ]);
  t.deepEqual(having(/\binstallProvider\(/), [
    'agent-tools/einvoice/registry.ts',
  ]);
  t.end();
});

closeTestFyo(fyo, __filename);
