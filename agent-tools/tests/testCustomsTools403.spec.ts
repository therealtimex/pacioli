/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: an agent enters an import's customs papers, a person approves
 * them, and the VAT return has them: the whole way with the tools alone.
 * Synthetic company, amounts in million đồng.
 */
import test from 'tape';
import { decideApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { listApproverActions } from '../selfApproval';
import { handleViewRequest } from '../viewHttp';
import { company, MONTHLY } from './carCompany381';
import { numbered } from './customsPapers403';
import { Any, closeAll, TOKEN } from './vatCompany287';
import { Company, file } from './vatFiled403';

const dong = (v: number) => String(Math.round(v * 1e6));
let seq = 0;
const call = async (c: Company, tool: string, input: Any, key?: string) =>
  (
    await invokeAgentTool(c.fyo, tool, {
      idempotencyKey: key ?? `customs-tools-${(seq += 1)}`,
      agentId: 'agent',
      reason: 'test',
      ...input,
    })
  ).result as Any;
const read = async (c: Company, input: Any = {}) =>
  (await invokeAgentTool(c.fyo, 'list_customs_declarations', input))
    .result as Any;
const refused = async (p: Promise<unknown>) => {
  try {
    await p;
    return 'done';
  } catch (e) {
    const { code, details, message } = e as Any;
    return `${String(details?.reason ?? code)} ${String(
      details?.field ?? ''
    )} ${String(message)}`;
  }
};
const approve = async (c: Company, what: Any) => {
  const { approval } = await call(c, 'request_approval', what);
  await decideApproval(
    c.fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
    },
    TOKEN
  );
};
const goods = (vat: number, more: Any = {}) => ({
  goods: 'Máy ép',
  customsValue: dong(vat * 10),
  vat: dong(vat),
  ...more,
});
const booking = (c: Company, day: string, vat: number) =>
  c.entry(day, [
    ['1331', vat],
    ['33312', -vat],
  ]);
const payment = (c: Company, day: string, vat: number) =>
  c.entry(day, [
    ['33312', vat],
    ['1121', -vat],
  ]);

test('403: from the draft to the return, with the tools alone', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy(
    [
      [100, 1, '1561'],
      [50, 1, '1561'],
    ],
    '2026-08-03'
  );
  const no = numbered(1);
  const booked = await booking(c, '2026-08-05', 11);
  const paid = await payment(c, '2026-08-06', 4);
  const input = {
    declarationNo: no,
    date: '2026-08-05',
    party: bill.party,
    goods: [goods(11, { duty: '0', bill: bill.name, billLine: 2 })],
  };
  const one = await call(c, 'draft_customs_declaration', input, 'the-first-1');
  t.equal(one.declaration.status, 'draft');
  t.equal(one.declaration.booking, null);
  t.deepEqual(one.declaration.goods, [
    {
      goods: 'Máy ép',
      customsValue: dong(110),
      duty: '0',
      otherTaxes: null,
      vat: dong(11),
      bill: bill.name,
      billShare: one.declaration.goods[0].billShare,
    },
  ]);
  t.ok(Number(one.declaration.goods[0].billShare) > 0, 'the whole line');
  t.deepEqual(one.approve, {
    schemaName: 'CustomsDeclaration',
    name: one.declaration.name,
    action: 'confirm',
  });
  const again = await call(
    c,
    'draft_customs_declaration',
    input,
    'the-first-1'
  );
  t.deepEqual(again, one, 'the same call makes nothing more');

  // The same number: change that one.
  t.match(
    await refused(call(c, 'draft_customs_declaration', input)),
    /^DECLARATION_ENTERED declarationNo .*as a draft\. Change that one/
  );
  const slip = {
    slipNo: 'S1',
    date: '2026-08-06',
    vat: dong(4),
    paidBy: paid.name,
  };
  t.match(
    await refused(call(c, 'draft_customs_slip', { declaration: no, ...slip })),
    /^DECLARATION_IS_DRAFT declaration .*give them in draft_customs_declaration/
  );
  t.match(
    await refused(
      call(c, 'draft_customs_booking', { declaration: no, entry: booked.name })
    ),
    /^DECLARATION_IS_DRAFT/
  );
  const changed = await call(c, 'draft_customs_declaration', {
    ...input,
    declaration: one.declaration.name,
    entry: booked.name,
    slips: [slip],
  });
  t.equal(changed.declaration.name, one.declaration.name);
  t.equal(changed.declaration.booking.entry, booked.name);
  t.equal(changed.declaration.goods.length, 1, 'replaced, not added');
  t.deepEqual(changed.postFirst, [], 'the entries are in the books');
  // Given again: the slip and booking of before are gone.
  const twice = await call(c, 'draft_customs_declaration', {
    ...input,
    declaration: one.declaration.name,
    entry: booked.name,
    slips: [slip],
  });
  t.equal(twice.declaration.slips.length, 1);

  const ask = { ...twice.approve, reason: 'test' };
  const { approval } = await call(c, 'request_approval', ask);
  const listed = await read(c, { declaration: no });
  t.deepEqual(
    listed.declarations[0].openApprovals.map((a: Any) => a.id),
    [approval.id]
  );
  t.deepEqual(listed.declarations[0].returns, [], 'a draft is on no return');
  await decideApproval(
    c.fyo,
    approval.id,
    {
      decision: 'approve',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
    },
    TOKEN
  );
  const [now] = (await read(c)).declarations;
  t.equal(now.status, 'approved');
  t.deepEqual(
    now.returns,
    [
      {
        slipNo: 'S1',
        period: '2026-08',
        vat: dong(4),
        rest: dong(4),
        state: 'due',
      },
    ],
    'the return of August is due, and nobody recorded it as filed'
  );
  t.deepEqual(now.missing, [
    'IMPORT_WAITS_FOR_SLIP',
    'IMPORT_RETURN_NOT_RECORDED',
  ]);
  t.deepEqual(now.openApprovals, []);

  // The rest is paid in September.
  const rest = await payment(c, '2026-09-04', 7);
  const later = await call(c, 'draft_customs_slip', {
    declaration: no,
    slipNo: 'S2',
    date: '2026-09-04',
    vat: dong(6),
    paidBy: rest.name,
  });
  t.match(
    await refused(
      call(c, 'draft_customs_slip', {
        declaration: no,
        slipNo: 'S2',
        date: '2026-09-04',
        vat: dong(7),
        paidBy: rest.name,
      })
    ),
    /^SLIP_ENTERED slipNo .*Change that one/
  );
  const right = await call(c, 'draft_customs_slip', {
    slip: later.slip.name,
    declaration: no,
    slipNo: 'S2',
    date: '2026-09-04',
    vat: dong(7),
    paidBy: rest.name,
  });
  t.equal(right.slip.name, later.slip.name);
  await approve(c, right.approve);
  const [done] = (await read(c)).declarations;
  t.deepEqual(done.missing, ['IMPORT_RETURN_NOT_RECORDED']);
  t.deepEqual(
    done.returns.map((r: Any) => [r.period, r.state]),
    [
      ['2026-08', 'due'],
      ['2026-09', 'due'],
    ]
  );
  t.ok(await file(c, '2026-08', { '40': 0, '43': 4, '24a': 4 }), 'filed');
  t.equal((await c.read('2026-08')).line('24a'), 4, 'on the return');
  const [filed] = (await read(c)).declarations;
  t.deepEqual(
    filed.returns.map((r: Any) => [r.period, r.state, r.onReturn, r.rest]),
    [
      ['2026-08', 'on', '2026-08', '0'],
      ['2026-09', 'due', undefined, dong(7)],
    ],
    'filed with it'
  );

  // The owner's page has the same, and the log names the declaration.
  const view = (query: Any, method = 'GET') =>
    handleViewRequest(
      {
        method,
        route: 'customs',
        params: {},
        query,
        headers: { authorization: `Bearer ${TOKEN}` },
      } as Any,
      { getFyo: () => c.fyo } as Any
    ) as Promise<Any>;
  t.deepEqual((await view({})).payload.customs, await read(c));
  t.equal(
    (await view({ declaration: no })).payload.customs.declarations.length,
    1
  );
  t.equal((await view({ declaration: '0' })).status, 404);
  t.equal((await view({}, 'POST')).status, 405);
  const log = JSON.stringify(await listApproverActions(c.fyo));
  t.ok(log.includes(`"name":"${no}"`), 'the log names it');

  // Approved: it stays as it is.
  t.match(
    await refused(
      call(c, 'draft_customs_declaration', {
        ...input,
        declaration: one.declaration.name,
      })
    ),
    /^DECLARATION_NOT_DRAFT .*approved, and stays as it is/
  );
  t.match(
    await refused(
      call(c, 'draft_customs_slip', {
        slip: right.slip.name,
        declaration: no,
        ...slip,
      })
    ),
    /^SLIP_NOT_DRAFT/
  );
  t.match(
    await refused(
      call(c, 'draft_customs_booking', { declaration: no, entry: booked.name })
    ),
    /^DECLARATION_BOOKED .*ask for approval to cancel the booking/
  );
  t.end();
});

test('403: what an agent gives wrong is said, and nothing is made', async (t) => {
  const c = await company(MONTHLY);
  const bill = await c.buy(
    [
      [100, 1, '1561'],
      [50, 1, '1561'],
    ],
    '2026-08-03'
  );
  const cancelled = await booking(c, '2026-08-05', 1);
  await cancelled.cancel();
  const good = {
    declarationNo: numbered(2),
    date: '2026-08-05',
    party: bill.party,
    goods: [goods(11)],
  };
  const slip = { slipNo: 'S1', date: '2026-08-06', vat: '1', paidBy: 'JV-1' };
  for (const [more, why] of [
    [{ declarationNo: '123' }, /declarationNo.*12 digits/],
    [{ party: 'Nobody Ltd' }, /NOT_FOUND.*Nobody Ltd/],
    [{ goods: [goods(11, { vat: '1,000' })] }, /whole đồng/],
    [{ goods: [goods(11, { bill: 'PINV-9' })] }, /no purchase invoice/],
    [{ goods: [goods(11, { bill: bill.name })] }, /has 2 lines: say which/],
    [
      { goods: [goods(11, { bill: bill.name, billLine: 3 })] },
      /has only 2 line/,
    ],
    [{ goods: [goods(11, { billLine: 1 })] }, /billLine.*without a bill/],
    [{ goods: [goods(11, { billShare: '5' })] }, /billShare.*without a bill/],
    [{ entry: 'JV-none' }, /no journal entry "JV-none"/],
    [{ entry: cancelled.name }, /^ENTRY_CANCELLED entry/],
    [{ slips: [{ ...slip, paidBy: 'JV-none' }] }, /slips\[0\]\.paidBy/],
    [{ declaration: '99' }, /no customs declaration "99"/],
  ] as [Any, RegExp][])
    t.match(
      await refused(call(c, 'draft_customs_declaration', { ...good, ...more })),
      why
    );
  const paid = await payment(c, '2026-08-06', 1);
  t.match(
    await refused(
      call(c, 'draft_customs_declaration', {
        ...good,
        slips: [
          { ...slip, paidBy: paid.name },
          { ...slip, paidBy: paid.name },
        ],
      })
    ),
    /slips\[1\]\.slipNo.*twice/
  );
  t.match(
    await refused(
      call(c, 'draft_customs_booking', { declaration: '5', entry: paid.name })
    ),
    /no customs declaration "5"/
  );
  t.deepEqual((await read(c)).declarations, [], 'nothing was made');
  t.match(await refused(read(c, { declaration: '7' })), /NOT_FOUND/);

  // A draft is taken away with what was drafted for it; the entries stay.
  const wrong = await call(c, 'draft_customs_declaration', {
    ...good,
    entry: (await booking(c, '2026-08-05', 11)).name,
    slips: [{ ...slip, paidBy: paid.name }],
  });
  const { name, booking: its, slips } = wrong.declaration;
  const discard = (schemaName: string, of: string) =>
    call(c, 'discard_draft', { schemaName, name: of });
  t.match(
    await refused(discard('CustomsSlip', slips[0].name)),
    /^DECLARATION_IS_DRAFT name .*give the declaration again without it/
  );
  const asked = await call(c, 'request_approval', wrong.approve);
  t.match(
    await refused(discard('CustomsDeclaration', name)),
    /is in .*\(pending\)/
  );
  await decideApproval(
    c.fyo,
    asked.approval.id,
    {
      decision: 'reject',
      approverId: 'Chủ',
      approverKind: 'human',
      reason: 'test',
    },
    TOKEN
  );
  const gone = await discard('CustomsDeclaration', name);
  t.deepEqual(gone.along, [
    { schemaName: 'CustomsBooking', name: its.name },
    { schemaName: 'CustomsSlip', name: slips[0].name },
  ]);
  t.match(
    JSON.stringify(gone.snapshot),
    new RegExp(`"declarationNo":"${numbered(2)}"`),
    'kept in the log'
  );
  t.deepEqual((await read(c)).declarations, []);
  t.ok(await c.fyo.db.exists('JournalEntry', paid.name), 'the entry stays');

  // Approved without its entry: then that comes by itself.
  const d = await call(c, 'draft_customs_declaration', good);
  await approve(c, d.approve);
  t.deepEqual((await read(c)).declarations[0].missing, [
    'IMPORT_WAITS_FOR_ENTRY',
  ]);
  const entry = await booking(c, '2026-08-05', 11);
  const b = await call(c, 'draft_customs_booking', {
    declaration: numbered(2),
    entry: entry.name,
  });
  t.match(
    await refused(
      call(c, 'draft_customs_booking', {
        declaration: numbered(2),
        entry: entry.name,
      })
    ),
    /^DECLARATION_BOOKED .*as a draft.*discard/
  );
  await approve(c, b.approve);
  t.deepEqual((await read(c)).declarations[0].missing, [
    'IMPORT_WAITS_FOR_SLIP',
  ]);
  t.deepEqual(
    (await read(c, { fromDate: '2026-08-06' })).declarations,
    [],
    'by the day of the declaration'
  );
  await closeAll();
  t.end();
});
