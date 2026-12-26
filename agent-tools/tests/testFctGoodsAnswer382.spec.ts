/**
 * Issue 382: the owner says whether a foreign contractor's goods and services
 * are priced separately (POST /api/approvals/settings `goodsPricedApart`).
 * Synthetic company only.
 */
import { savedGoodsApart } from 'models/regionalModels/vn/fctReturnChoices';
import test from 'tape';
import { handleApprovalsRequest } from '../approverHttp';
import { invokeAgentTool } from '../invoke';
import { GOODS_BILLS_SHOWN } from '../fct/goodsView';
import { handleViewRequest, ViewRoute } from '../viewHttp';
import { dateFromISO } from '../money';
import { APPROVER_ACTION } from '../selfApproval';
import { Any, closeAll, make, TOKEN } from './vatCompany287';

const company = async () => {
  const c = await make('tt133', undefined, false);
  const { fyo } = c;
  const add = async (schemaName: string, values: Any) => {
    const doc = fyo.doc.getNewDoc(schemaName, values) as Any;
    await doc.sync();
    return doc;
  };
  await add('Tax', {
    name: 'Import',
    details: [
      { account: c.acc('1331'), rate: 10 },
      { account: c.acc('33312'), rate: -10 },
    ],
  });
  for (const name of ['X', 'Y'])
    await add('Party', {
      name,
      role: 'Supplier',
      defaultAccount: c.acc('331'),
      foreignContractor: true,
      fctVatGroup: 'services',
      fctCitLine: 'services',
      fctPriceIncludesTax: 'includes',
    });
  const bill = async (taxes: (string | null)[], more: Any = {}) => {
    const doc = await add('PurchaseInvoice', {
      party: 'X',
      account: c.acc('331'),
      date: dateFromISO('2026-08-05'),
      items: taxes.map((tax) => ({
        item: 'Dịch vụ',
        quantity: 1,
        rate: fyo.pesa(1_000_000),
        tax,
      })),
      ...more,
    });
    await doc.submit();
    return doc;
  };
  const say = async (goodsPricedApart: Any, more: Any = {}) => {
    try {
      const r = (await handleApprovalsRequest(
        {
          method: 'POST',
          action: 'settings',
          query: {},
          body: {
            goodsPricedApart: { party: 'X', ...goodsPricedApart },
            approverId: 'Owner (synthetic)',
            approverKind: 'human',
            reason: 'as the contract says',
            ...more,
          },
          headers: { authorization: `Bearer ${more.token ?? TOKEN}` },
        },
        { getFyo: () => fyo }
      )) as { payload: Any };
      const p = r.payload;
      return p.success === false
        ? { code: p.code, field: p.details?.field, words: p.error ?? p.message }
        : p.goodsPricedApartRequest;
    } catch (e) {
      const err = e as Any;
      return {
        code: err.code,
        field: err.details?.field,
        words: String(err.message),
      };
    }
  };
  const saved = async () =>
    (await savedGoodsApart(fyo)).map((a) => [
      a.party,
      a.bill,
      a.apart,
      a.goods,
    ]);
  const rows = async (schema: string) =>
    ((await fyo.db.getAllRaw(schema, { fields: ['name'] })) as Any[]).length;
  const term = async (change: Any, party = 'X') => {
    const doc = (await fyo.doc.getDoc('Party', party)) as Any;
    await doc.setMultiple(change);
    await doc.sync();
  };
  const view = async (route: ViewRoute, query: Any = {}) => {
    const { payload } = (await handleViewRequest(
      {
        method: 'GET',
        route,
        params: {},
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    )) as { payload: Any };
    return payload;
  };
  const goodsOf = async (party = 'X') => {
    const { foreignContractors } = await view('foreign-contractors');
    const { goods } = foreignContractors.contractors.find(
      (x: Any) => x.party === party
    );
    return [goods.apart, goods.bills, goods.unanswered, !!goods.savedOn];
  };
  let seq = 0;
  const agent = async (change: Any, party = 'X') => {
    try {
      return (
        await invokeAgentTool(fyo, 'set_party_foreign_contractor', {
          party,
          ...change,
          idempotencyKey: `goods-answer-${++seq}`,
          agentId: 'agent',
          reason: 'test',
        })
      ).result as Any;
    } catch (e) {
      const err = e as Any;
      return { field: err.details?.field, words: String(err.message) };
    }
  };
  return { ...c, bill, say, saved, rows, term, agent, view, goodsOf };
};

test('382: the owner says it, for all bills or for one', async (t) => {
  const c = await company();
  const actions = await c.rows(APPROVER_ACTION);
  const yes = await c.say({ apart: true });
  t.deepEqual([yes.changed, !!yes.actionId], [true, true], 'saved');
  t.match(yes.words, /^Saved: goods and services on X's bills have prices/);
  t.deepEqual(await c.saved(), [['X', null, true, []]], 'as it was said');
  t.equal(await c.rows(APPROVER_ACTION), actions + 1, 'one action');
  const [action] = (await c.fyo.db.getAllRaw(APPROVER_ACTION, {
    fields: ['action', 'approverId', 'reason'],
    filters: { name: yes.actionId },
  })) as Any[];
  t.deepEqual(
    [action.action, action.approverId, action.reason],
    ['set_fct_goods_priced_apart', 'Owner (synthetic)', 'as the contract says'],
    'who and why'
  );
  const again = await c.say({ apart: true });
  t.deepEqual([again.changed, again.actionId], [false, null], 'the same again');
  t.match(again.words, /^Nothing changed/);
  t.equal(await c.rows(APPROVER_ACTION), actions + 1, 'records nothing');

  const mixed = await c.bill(['Import', null, null], {
    date: dateFromISO('2025-12-30'),
  });
  const [first, second, third] = mixed.items.map((i: Any) => i.name);
  const one = await c.say({
    bill: mixed.name,
    apart: true,
    goods: [second, first, second],
  });
  t.equal(one.changed, true, 'and for one bill');
  t.deepEqual(
    await c.saved(),
    [
      ['X', null, true, []],
      ['X', mixed.name, true, [second]],
    ],
    'only the line that doesn’t show it itself is kept, once'
  );
  const years = (
    (await c.fyo.db.getAllRaw('FctReturnChoice', {
      fields: ['year', 'choice'],
      filters: { choice: 'goodsPricedApart' },
    })) as Any[]
  ).map((r) => r.year);
  t.ok(years.includes('2025'), 'filed under the bill’s year');
  const more = await c.say({
    bill: mixed.name,
    apart: true,
    goods: [second, third],
  });
  t.equal(more.changed, true, 'another line is a change');
  t.equal((await c.say({ bill: mixed.name, apart: false })).changed, true);
  t.deepEqual((await c.saved())[1], ['X', mixed.name, false, []], 'a no');
  t.equal((await c.say({ bill: mixed.name, apart: null })).changed, true);
  t.deepEqual(await c.saved(), [['X', null, true, []]], 'taken back');
  t.equal(
    (await c.say({ bill: mixed.name, apart: null })).changed,
    false,
    'nothing left to take back'
  );
  await mixed.cancel();
  t.equal(
    (await c.say({ bill: mixed.name, apart: null })).changed,
    false,
    'a cancelled bill’s answer can be taken back as well'
  );
  await closeAll();
});

test('382: what isn’t saved', async (t) => {
  const c = await company();
  const mixed = await c.bill(['Import', null]);
  const plain = await c.bill([null, null]);
  const theirs = await c.bill([null], { party: 'Y' });
  const draft = c.fyo.doc.getNewDoc('PurchaseInvoice', {
    party: 'X',
    account: c.acc('331'),
    date: dateFromISO('2026-08-05'),
    items: [{ item: 'Dịch vụ', quantity: 1, rate: c.fyo.pesa(1), tax: null }],
  }) as Any;
  await draft.sync();
  const [, service] = mixed.items.map((i: Any) => i.name);
  const actions = await c.rows(APPROVER_ACTION);
  const f = 'goodsPricedApart.';
  for (const [name, given, field, words] of [
    ['nobody by that name', { party: 'Z', apart: true }, 'party', /named Z/],
    ['no such bill', { bill: 'none', apart: true }, 'bill', /isn't a posted/],
    ['a draft', { bill: draft.name, apart: true }, 'bill', /isn't a posted/],
    ['another’s', { bill: theirs.name, apart: true }, 'bill', /bill of X's/],
    ['another’s, no', { bill: theirs.name, apart: false }, 'bill', /X's/],
    ['no goods', { bill: plain.name, apart: true }, 'goods', /No line of/],
    [
      'a line of another bill',
      { bill: plain.name, apart: true, goods: [service] },
      'goods',
      /has no line/,
    ],
    ['lines, no bill', { apart: true, goods: [service] }, 'goods', /one bill/],
    [
      'lines with a no',
      { bill: mixed.name, apart: false, goods: [service] },
      'goods',
      /one bill/,
    ],
  ] as const) {
    const r = await c.say(given);
    t.equal(r.field, `${f}${field}`, `${name}: where`);
    t.match(String(r.words), words, `${name}: why`);
    t.match(String(r.words), /Nothing was saved\.$/, `${name}: said`);
  }
  const delegate = await c.say({ apart: true }, { approverKind: 'delegate' });
  t.deepEqual(
    [delegate.code, delegate.field],
    ['OWNER_ONLY', 'approverKind'],
    'not the Delegate'
  );
  const wrong = await c.say({ apart: true }, { token: 'x'.repeat(40) });
  t.ok(wrong.code, `nor without the owner's key: ${String(wrong.code)}`);
  t.deepEqual(await c.saved(), [], 'nothing saved');
  t.equal(await c.rows(APPROVER_ACTION), actions, 'nothing recorded');
  await closeAll();
});

test('382: the answer and the saved rates', async (t) => {
  const c = await company();
  const UNSPLIT = 'servicesWithGoodsUnsplit';
  await c.term({ fctCitLine: UNSPLIT });
  const both = await c.say({ apart: true });
  t.equal(both.field, 'goodsPricedApart.apart', 'not with the unsplit rate');
  t.equal((await c.say({ apart: false })).changed, true, 'a no can be');
  await c.term({ fctCitLine: 'services' });
  t.equal((await c.say({ apart: true })).changed, true, 'nor the other way');
  const r = await c.agent({ citLine: UNSPLIT });
  t.equal(r.field, 'citLine', 'the rate is refused');
  t.match(r.words, /X's goods and services have prices of their own, so/);
  t.equal(
    (await c.agent({ citLine: UNSPLIT }, 'Y')).changed,
    true,
    'Y’s isn’t'
  );
  await c.say({ apart: null });
  const mixed = await c.bill(['Import', null]);
  await c.say({ bill: mixed.name, apart: true });
  t.ok(
    (await c.agent({ citLine: UNSPLIT })).words.includes(`on ${mixed.name},`),
    'an answer for one bill as well, and it is named'
  );
  await c.say({ bill: mixed.name, apart: null });
  t.equal((await c.agent({ citLine: UNSPLIT })).changed, true, 'now it can');

  for (const [name, terms, words] of [
    [
      'VAT 3%',
      {
        fctVatGroup: 'productionTransportConstructionWithMaterials',
        fctCitLine: 'services',
      },
      /VAT 3%/,
    ],
    [
      'corporate tax for goods',
      { fctVatGroup: 'services', fctCitLine: 'goods' },
      /corporate tax 1%, which is for goods/,
    ],
  ] as const) {
    await c.term(terms);
    const asked = await c.say({ apart: true });
    t.equal(asked.field, 'goodsPricedApart.ratesAreForServices', name);
    t.match(asked.words, words, `${name}: what`);
    const sure = await c.say({ apart: true, ratesAreForServices: true });
    t.equal(sure.changed, true, `${name}: saved when they have checked`);
    t.equal((await c.say({ apart: false })).changed, true, `${name}: a no`);
  }
  await closeAll();
});

test('382: many bills: the newest, and every one to ask about', async (t) => {
  const c = await company();
  const oldest = await c.bill(['Import'], {
    date: dateFromISO('2026-07-01'),
  });
  const said = await c.bill([null], { date: dateFromISO('2026-07-02') });
  await c.bill([null], { date: dateFromISO('2026-07-03') });
  for (let i = 0; i < GOODS_BILLS_SHOWN; i++) await c.bill([null]);
  await c.say({ bill: said.name, apart: false });
  const { contractorGoods: g } = await c.view('contractor-goods', {
    party: 'X',
  });
  t.deepEqual(
    [g.bills.length, g.more],
    [GOODS_BILLS_SHOWN + 2, 1],
    'one old bill with neither is counted, not shown'
  );
  t.deepEqual(
    g.bills.slice(-2).map((b: Any) => b.bill),
    [said.name, oldest.name],
    'an answer, or imported goods: shown however old'
  );
  await closeAll();
});

test('382: what the page reads to ask', async (t) => {
  const c = await company();
  t.deepEqual(await c.goodsOf(), [null, 0, 0, false], 'nothing yet');
  const mixed = await c.bill(['Import', null]);
  await c.bill([null], { date: dateFromISO('2026-08-09') });
  await c.bill([null], { party: 'Y' });
  t.deepEqual(await c.goodsOf(), [null, 0, 1, false], 'imported goods');
  t.deepEqual(await c.goodsOf('Y'), [null, 0, 0, false], 'theirs only');
  const other = await c.bill(['Import', null]);
  t.deepEqual(await c.goodsOf(), [null, 0, 2, false], 'on two bills');
  await c.say({ bill: other.name, apart: false });
  t.deepEqual(
    await c.goodsOf(),
    [null, 1, 1, false],
    'an answer for one leaves the other to ask about'
  );
  await other.cancel();
  await c.say({ apart: true });
  const [, service] = mixed.items.map((i: Any) => i.name);
  await c.say({ bill: mixed.name, apart: true, goods: [service] });
  t.deepEqual(await c.goodsOf(), [true, 1, 0, true], 'once it is said');

  const { contractorGoods: g } = await c.view('contractor-goods', {
    party: 'X',
  });
  t.deepEqual(
    [g.party, g.more, g.bills.map((b: Any) => b.date)],
    ['X', 0, ['2026-08-09', '2026-08-05']],
    'their bills, the newest first'
  );
  const [plain, both] = g.bills;
  t.deepEqual(
    [plain.apart, plain.goods, plain.total],
    [null, '0.00', '1000000.00'],
    'one with no goods and no answer'
  );
  t.deepEqual(
    [both.bill, both.apart, both.goods, both.total, both.currency],
    [mixed.name, true, '2000000.00', '2000000.00', 'VND'],
    'one with both'
  );
  t.deepEqual(
    both.lines.map((l: Any) => [l.item, l.amount, l.imported, l.named]),
    [
      ['Dịch vụ', '1000000.00', true, false],
      ['Dịch vụ', '1000000.00', false, true],
    ],
    'goods by itself, and goods because the owner said so'
  );
  for (let i = 10; i < 41; i++)
    await c.bill([null], {
      date: dateFromISO(`2026-09-${String((i % 28) + 1).padStart(2, '0')}`),
    });
  const { contractorGoods: many } = await c.view('contractor-goods', {
    party: 'X',
  });
  t.deepEqual(
    [many.bills.length, many.more, many.bills[30].bill],
    [31, 2, mixed.name],
    'the newest 30, and an older one with goods'
  );
  await closeAll();
});
