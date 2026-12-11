/**
 * #74 A1 part 2 (agent r201b): set_till_settings' card clearing switch,
 * `cardClearing: { on: true, method? }`, on the core's
 * ensureCardClearingAccounts (#74 C1).
 * - Per chart (Circular 99, Circular 133, US standard, US nonprofit): the
 *   clearing account, the fee account and the "Card" method, made; the till
 *   offers Card on the clearing account.
 * - Twice: nothing doubles. Audited (SettingChanged) each time.
 * - Circular 99 with 113 typed Bank: 113 itself, said so.
 * - A "Card" method already there is never moved; the answer says where it
 *   posts and how to move it.
 * - A US nonprofit: the fundraising words for card fees on donations.
 * - Refusals save nothing: `on: false`, a blank method, an account in the
 *   way.
 * - A card sale after it posts on the clearing account.
 * All names and figures are made up (rule 9).
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import { toCalendarDate } from 'utils/dates';
import { handleApprovalsRequest } from '../approverHttp';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { handleTillRequest } from '../till/tillHttp';

const APPROVER_TOKEN = 'test-approver-token-card-switch-74';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let seq = 0;
const auth = { authorization: `Bearer ${APPROVER_TOKEN}` };
const opened: Fyo[] = [];
const daysAgo = (n: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return toCalendarDate(d) as string;
};

async function company(
  country: string,
  organizationType?: string,
  gated = false
): Promise<Fyo> {
  const fyo = getTestFyo(gated ? { postingGate: approvalsPostingGate } : {});
  const options = await resolveSetupWizardOptions(fyo, {
    companyName: `Card Switch ${country} ${organizationType ?? ''} (synthetic)`,
    bankName: 'Synthetic Bank',
    country,
    ...(organizationType ? { organizationType } : {}),
    fiscalYearStart: `${daysAgo(5).slice(0, 7)}-01`,
  } as Any);
  await setupInstance(':memory:', options, fyo);
  opened.push(fyo);
  return fyo;
}

const write = async (fyo: Fyo, input: Record<string, unknown>) =>
  (
    await invokeAgentTool(fyo, 'set_till_settings', {
      idempotencyKey: `card-switch-74-${++seq}`,
      agentId: 'card-agent',
      reason: 'issue 74 test',
      ...input,
    })
  ).result as Any;
async function fails(fyo: Fyo, input: Record<string, unknown>) {
  try {
    await write(fyo, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  throw new Error('set_till_settings unexpectedly succeeded');
}

const methods = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw('PaymentMethod', {
      fields: ['name', 'account'],
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  ).map((m) => `${m.name as string} → ${(m.account as string) || '-'}`);
const accountCount = async (fyo: Fyo) =>
  (await fyo.db.getAllRaw('Account', { fields: ['name'] })).length;
const audits = async (fyo: Fyo) =>
  (
    (await fyo.db.getAllRaw('AuditRecord', {
      fields: ['name', 'kind', 'before', 'after'],
      orderBy: 'created',
      order: 'asc',
    })) as Any[]
  ).filter((r) => String(r.after).includes('cardClearing'));
const byNumber = async (fyo: Fyo, accountNumber: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountNumber },
    })) as Any[]
  )[0]?.name as string | undefined;

const CHARTS = [
  {
    label: 'VN Circular 99',
    country: 'Vietnam',
    type: 'tt99',
    clearing: '1131 - Tiền thẻ đang chuyển',
    fees: ['6417 - Chi phí dịch vụ mua ngoài', false],
    note: 'is now a heading',
  },
  {
    label: 'VN Circular 133',
    country: 'Vietnam',
    type: 'tt133',
    clearing: '1128 - Tiền thẻ đang chuyển',
    fees: ['6421 - Chi phí bán hàng', false],
    note: null,
  },
  {
    label: 'US standard (C corporation)',
    country: 'United States',
    type: 'c-corp',
    clearing: 'Card Clearing',
    fees: ['Merchant Fees', true],
    note: null,
  },
  {
    label: 'US nonprofit',
    country: 'United States',
    type: 'nonprofit',
    clearing: '1030 - Card clearing',
    fees: ['6210 - Merchant fees', true],
    note: 'fundraising',
  },
] as const;

for (const c of CHARTS) {
  test(`${c.label}: turned on, the accounts and the Card method; twice, nothing doubles`, async (t) => {
    const fyo = await company(c.country, c.type);
    const r = await write(fyo, { cardClearing: { on: true } });
    const cc = r.cardClearing;
    t.deepEqual(
      [
        cc.on,
        cc.method,
        cc.clearingAccount.name,
        cc.clearingAccount.created,
        cc.feeAccount.name,
        cc.feeAccount.created,
      ],
      [
        true,
        { name: 'Card', account: c.clearing, created: true, onClearing: true },
        c.clearing,
        true,
        c.fees[0],
        c.fees[1],
      ],
      'the clearing account and the method made; the fee account made or the chart’s own'
    );
    t.deepEqual(
      (r.till?.methods as Any[])
        ?.filter((m) => m.name === 'Card')
        .map((m) => [m.name, m.type, m.account]),
      [['Card', 'Bank', c.clearing]],
      'the till offers Card, on the clearing account'
    );
    t.deepEqual(
      [
        r.created,
        r.till?.name ?? null,
        (await fyo.db.getAllRaw('POSProfile', { fields: ['name'] })).length,
      ],
      [false, null, 0],
      'card clearing alone makes no till profile: the company’s unnamed till offers it'
    );
    const notes = (cc.notes as string[]).join(' ');
    if (c.note)
      t.ok(notes.includes(c.note), `the answer says: …${c.note}… (${notes})`);
    else
      t.notOk(/heading|fundraising|itself/.test(notes), 'no chart note here');
    t.ok(
      notes.includes('Card takings from before stay'),
      'earlier card takings stay where they posted'
    );
    const audit1 = await audits(fyo);
    t.deepEqual(
      [
        audit1.length,
        audit1[0]?.kind,
        JSON.parse(audit1[0]?.after ?? 'null')?.cardClearing?.made,
      ],
      [
        1,
        'SettingChanged',
        [c.clearing, ...(c.fees[1] ? [c.fees[0]] : []), 'method Card'],
      ],
      'audited: what was made'
    );

    const count = await accountCount(fyo);
    const ms = await methods(fyo);
    const again = await write(fyo, { cardClearing: { on: true } });
    t.deepEqual(
      [
        again.cardClearing.clearingAccount.created,
        again.cardClearing.feeAccount.created,
        again.cardClearing.method.created,
        again.cardClearing.method.onClearing,
        await accountCount(fyo),
        await methods(fyo),
      ],
      [false, false, false, true, count, ms],
      'twice: everything found, nothing made, no second account or method'
    );
    const audit2 = await audits(fyo);
    t.deepEqual(
      [
        audit2.length,
        JSON.parse(audit2[1]?.after ?? 'null')?.cardClearing?.made,
      ],
      [2, []],
      'the second call audited too, making nothing'
    );
    t.end();
  });
}

test('Circular 99 with 113 typed Bank: 113 is the clearing account itself, and the answer says so', async (t) => {
  const fyo = await company('Vietnam', 'tt99');
  const n113 = (await byNumber(fyo, '113'))!;
  const d = await fyo.doc.getDoc('Account', n113);
  await d.setAndSync('accountType', 'Bank');
  const count = await accountCount(fyo);
  const r = await write(fyo, { cardClearing: { on: true } });
  t.deepEqual(
    [
      r.cardClearing.clearingAccount,
      r.cardClearing.method.account,
      await accountCount(fyo),
    ],
    [{ name: n113, accountNumber: '113', created: false }, n113, count],
    '113 is used; no 1131'
  );
  const notes = (r.cardClearing.notes as string[]).join(' ');
  t.ok(
    notes.includes(
      `${n113} already has the type Bank, so it is the card clearing account itself`
    ),
    `said so (${notes})`
  );
  t.notOk(notes.includes('heading'), 'and 113 did not become a heading');
  t.end();
});

test('a Card method already there is never moved: the answer says where it posts and how to move it', async (t) => {
  const fyo = await company('United States', 'c-corp');
  const bank = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Bank', isGroup: false },
    })) as Any[]
  )[0].name as string;
  await fyo.doc
    .getNewDoc('PaymentMethod', { name: 'Card', type: 'Bank', account: bank })
    .sync();
  const r = await write(fyo, { cardClearing: { on: true } });
  t.deepEqual(
    [
      r.cardClearing.method,
      await fyo.getValue('PaymentMethod', 'Card', 'account'),
    ],
    [{ name: 'Card', account: bank, created: false, onClearing: false }, bank],
    'Card still posts to the bank'
  );
  const [audit] = await audits(fyo);
  t.deepEqual(
    [
      JSON.parse(audit?.before ?? 'null')?.cardClearing,
      JSON.parse(audit?.after ?? 'null')?.cardClearing?.account,
    ],
    [{ method: 'Card', account: bank }, bank],
    'audited: Card on the bank before and after'
  );
  const notes = (r.cardClearing.notes as string[]).join(' ');
  t.ok(
    notes.includes(`posts to ${bank}; it was left as it is`) &&
      notes.includes(
        'paymentMethods [{ method: "Card", account: "Card Clearing" }]'
      ),
    `where it posts, and how to move it (${notes})`
  );
  // Moved as the answer says: it is then on the clearing account (a first
  // till setting other than card clearing makes the till's profile, which
  // needs a location).
  await fyo.doc.getNewDoc('Location', { name: 'Moved Corner' }).sync();
  await write(fyo, {
    location: 'Moved Corner',
    paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
  });
  const after = await write(fyo, { cardClearing: { on: true } });
  t.equal(after.cardClearing.method.onClearing, true, 'moved: on clearing');
  t.end();
});

test('refusals save nothing: on false, a blank method, a method that is not a card one, an account in the way', async (t) => {
  const fyo = await company('United States', 'c-corp');
  await fyo.doc
    .getNewDoc('PaymentMethod', { name: 'Till Float', type: 'Cash' })
    .sync();
  const count = await accountCount(fyo);
  const ms = await methods(fyo);
  const profiles = async () =>
    (await fyo.db.getAllRaw('POSProfile', { fields: ['name'] })).length;

  const off = await fails(fyo, { cardClearing: { on: false } });
  t.deepEqual(
    [off.code, off.details?.issues?.map((i: Any) => i.field)],
    ['VALIDATION_ERROR', ['cardClearing.on']],
    'on false: refused, with how to move the method instead'
  );
  t.ok(
    /paymentMethods/.test(off.details?.issues?.[0]?.message ?? ''),
    'the words say how'
  );

  const blank = await fails(fyo, { cardClearing: { on: true, method: '   ' } });
  t.deepEqual(
    [blank.code, blank.details?.field],
    ['VALIDATION_ERROR', 'cardClearing.method'],
    'a blank method name: refused on cardClearing.method'
  );

  // agent r203c: fees with no fee account named, and none card clearing
  // made (it isn't on here): refused on feeAccount, saying how.
  const noFee = (await invokeAgentTool(fyo, 'draft_card_payout', {
    idempotencyKey: `card-switch-74-${++seq}`,
    agentId: 'card-agent',
    reason: 'issue 74 test',
    clearingAccount: 'Nowhere Clearing',
    bankAccount: 'Nowhere Bank',
    date: '2026-01-02',
    net: '1.00',
    fees: '0.10',
  }).catch((e) => e)) as Any;
  const feeIssue = (noFee.details?.issues ?? []).find(
    (i: Any) => i.field === 'feeAccount'
  );
  t.ok(
    feeIssue && String(feeIssue.message).includes('turn card clearing on'),
    `no fee account there: refused on feeAccount, saying how (${String(
      feeIssue?.message
    )})`
  );

  // agent r202 (the lead's decision on verifier r146 S3-1): a card method
  // only. The setup methods and any cash method: refused, nothing made.
  for (const [method, why] of [
    ['Cash', 'every company starts with'],
    ['Bank', 'every company starts with'],
    ['transfer', 'every company starts with'],
    ['Till Float', 'it takes cash'],
  ]) {
    const no = await fails(fyo, { cardClearing: { on: true, method } });
    t.deepEqual(
      [no.code, no.details?.field, no.details?.reason],
      ['VALIDATION_ERROR', 'cardClearing.method', 'NOT_A_CARD_METHOD'],
      `"${method}": refused, not a card method`
    );
    t.ok(
      String(no.message).includes(why) &&
        String(no.message).includes("isn't card money"),
      `"${method}": the words say why (${String(no.message).slice(0, 120)})`
    );
  }
  t.deepEqual(
    [await accountCount(fyo), await methods(fyo)],
    [count, ms],
    'nothing made by any of them (no "Card Clearing (Bank)", no fee account)'
  );

  await fyo.doc
    .getNewDoc('Account', {
      name: 'Card Clearing',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Switch Corner' }).sync();
  const way = await fails(fyo, {
    location: 'Switch Corner',
    cardClearing: { on: true },
  });
  t.deepEqual(
    [way.code, way.details?.reason, way.details?.account],
    ['BUSINESS_RULE_VIOLATION', 'NOT_A_CLEARING_ACCOUNT', 'Card Clearing'],
    'a "Card Clearing" that is an expense: refused, naming it'
  );
  t.deepEqual(
    [
      await accountCount(fyo),
      await methods(fyo),
      await profiles(),
      (await audits(fyo)).length,
    ],
    [count + 1, ms, 0, 0],
    'nothing made (only the account the test made), no till, no audit'
  );
  t.end();
});

test('agent r202 (S4-1): card clearing and the new method’s account in one call', async (t) => {
  // The clearing account the call makes, named before it exists.
  const a = await company('United States', 'c-corp');
  await a.doc.getNewDoc('Location', { name: 'One Call Corner' }).sync();
  const one = await write(a, {
    location: 'One Call Corner',
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
  });
  t.deepEqual(
    one.cardClearing.method,
    { name: 'Card', account: 'Card Clearing', created: true, onClearing: true },
    'one call: Card made, on the clearing account the same call made'
  );

  // Another account for it: made there, and the answer says so.
  const b = await company('United States', 'c-corp');
  await b.doc.getNewDoc('Location', { name: 'One Call Corner' }).sync();
  const bank = (
    (await b.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Bank', isGroup: false },
    })) as Any[]
  )[0].name as string;
  const two = await write(b, {
    location: 'One Call Corner',
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: bank }],
  });
  t.deepEqual(
    [
      two.cardClearing.method,
      await b.getValue('PaymentMethod', 'Card', 'account'),
    ],
    [{ name: 'Card', account: bank, created: true, onClearing: false }, bank],
    'Card made and put on the bank, as paymentMethods asked'
  );
  t.ok(
    (two.cardClearing.notes as string[]).some((x) =>
      x.includes(`was made and, as paymentMethods asked, posts to ${bank}`)
    ),
    'the answer says where it posts and that card sales won’t wait on clearing'
  );

  // An account that is nowhere: refused with the words, nothing made.
  const c = await company('United States', 'c-corp');
  await c.doc.getNewDoc('Location', { name: 'One Call Corner' }).sync();
  const before = await accountCount(c);
  const ms = await methods(c);
  const no = await fails(c, {
    location: 'One Call Corner',
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: 'Nowhere Clearing' }],
  });
  t.deepEqual(
    [no.code, no.details?.field, await accountCount(c), await methods(c)],
    ['VALIDATION_ERROR', 'paymentMethods[0].account', before, ms],
    'an unknown account: refused on it, nothing made'
  );
  t.ok(
    String(no.message).includes('turn card clearing on first'),
    'the words say: turn card clearing on first'
  );
  t.end();
});

test('agent r203 (agent-verify r147 S4-1, S4-2): no till yet and no location; an account card clearing makes that is not Bank or Cash', async (t) => {
  // No till profile, no location: paymentMethods needs a profile, and a
  // new profile needs a location. Refused in words, nothing made.
  const a = await company('United States', 'c-corp');
  const before = await accountCount(a);
  const ms = await methods(a);
  const noLoc = await fails(a, {
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
  });
  t.deepEqual(
    [
      noLoc.code,
      (noLoc.details?.issues ?? []).map((i: Any) => i.field),
      await accountCount(a),
      await methods(a),
      await a.db.getAllRaw('POSProfile', { fields: ['name'] }),
    ],
    ['VALIDATION_ERROR', ['location'], before, ms, []],
    'refused on location; no account, method or till made'
  );
  t.ok(
    /needs a location/.test(String(noLoc.message)) &&
      /create_location/.test(String(noLoc.message)) &&
      !/Value missing/.test(String(noLoc.message)),
    'the words say a till needs a location and how to make one, not the raw core words'
  );

  // The fee account card clearing makes in the same call is an expense
  // account: refused as a method's account, nothing made.
  const b = await company('United States', 'c-corp');
  await b.doc.getNewDoc('Location', { name: 'Fee Corner' }).sync();
  const bBefore = await accountCount(b);
  const bMs = await methods(b);
  const fee = await fails(b, {
    location: 'Fee Corner',
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: 'Merchant Fees' }],
  });
  t.deepEqual(
    [fee.code, fee.details?.field, await accountCount(b), await methods(b)],
    ['VALIDATION_ERROR', 'paymentMethods[0].account', bBefore, bMs],
    'Merchant Fees, made by the same call, is not Bank or Cash: refused, nothing made'
  );
  t.ok(
    String(fee.message).includes(
      '"Merchant Fees" is not a Bank or Cash account'
    ),
    'the words name it'
  );
  t.end();
});

test('agent r202 (S4-2): card clearing alone is not refused while the unnamed till has a session open; a profile would be', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = await company('United States', 'c-corp');
  await fyo.doc.getNewDoc('Location', { name: 'Open Corner' }).sync();
  await fyo.db.update('POSSettings', { inventory: 'Open Corner' });
  await fyo.singles.POSSettings!.load();
  const opened = (await handleTillRequest(
    {
      method: 'POST',
      parts: [],
      body: {
        idempotencyKey: `card-switch-74-key-${++seq}-abcdefgh`,
        openedBy: 'Su',
        openingCount: [{ denomination: '50', count: 2 }],
      },
      headers: auth,
    },
    { getFyo: () => fyo }
  )) as { status: number; payload: Any };
  t.equal(opened.status, 200, "a session open on the company's unnamed till");
  const profile = await fails(fyo, { location: 'Open Corner' });
  t.deepEqual(
    [profile.code, profile.details?.reason],
    ['CONFLICT', 'TILL_SESSION_OPEN'],
    'a first profile: refused while it is open'
  );
  const on = await write(fyo, { cardClearing: { on: true } });
  t.deepEqual(
    [
      on.cardClearing.method.onClearing,
      on.created,
      (await fyo.db.getAllRaw('POSProfile', { fields: ['name'] })).length,
    ],
    [true, false, 0],
    'card clearing alone: on, no profile made, not refused'
  );
  t.end();
});

test('a card sale after it posts on the clearing account', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = APPROVER_TOKEN;
  delete process.env.PACIOLI_AGENT_TOOL_TOKEN;
  const fyo = await company('United States', 'c-corp', true);
  const income = (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { rootType: 'Income', isGroup: false },
      orderBy: 'name',
      order: 'asc',
    })) as Any[]
  )[0].name as string;
  await fyo.doc
    .getNewDoc('Item', {
      name: 'Switch Tea',
      rate: fyo.pesa(4.5),
      for: 'Both',
      incomeAccount: income,
    })
    .sync();
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Walk-in Su',
      role: 'Customer',
      defaultAccount: 'Debtors',
    })
    .sync();
  await fyo.doc.getNewDoc('Location', { name: 'Switch Corner' }).sync();
  await fyo.db.update('POSSettings', { inventory: 'Switch Corner' });
  await fyo.singles.POSSettings!.load();
  const on = await write(fyo, {
    location: 'Switch Corner',
    customer: 'Walk-in Su',
    cardClearing: { on: true },
  });
  t.equal(on.cardClearing.method.account, 'Card Clearing', 'turned on');

  const till = (parts: string[], body: Record<string, unknown>) =>
    handleTillRequest(
      { method: 'POST', parts, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const approvals = (id: string, action: 'decide' | 'post', body: Any) =>
    handleApprovalsRequest(
      { method: 'POST', id, action, body, headers: auth },
      { getFyo: () => fyo }
    ) as Promise<{ status: number; payload: Any }>;
  const key = () => `card-switch-74-key-${++seq}-abcdefgh`;
  const count = [{ denomination: '50', count: 2 }];
  const opened = await till([], {
    idempotencyKey: key(),
    openedBy: 'Su',
    openingCount: count,
  });
  const s = opened.payload.session.name as string;
  const sale = await till([s, 'sales'], {
    idempotencyKey: key(),
    customer: 'Walk-in Su',
    draftedBy: 'Su',
    lines: [{ item: 'Switch Tea', quantity: 2 }],
    payments: [{ method: 'Card', amount: '9.00' }],
    expectedGrandTotal: '9.00',
  });
  t.equal(sale.status, 200, 'a card sale');
  const closed = await till([s, 'close'], {
    idempotencyKey: key(),
    closingCount: count,
    cashOut: null,
    closedBy: 'Su',
    expectedDifference: '0.00',
  });
  const batch = closed.payload.batch.id as string;
  const d = await approvals(batch, 'decide', {
    decision: 'approve',
    approverId: 'Su',
    approverKind: 'human',
    reason: 'counted',
  });
  const p = await approvals(batch, 'post', { postedBy: 'Su' });
  t.deepEqual([closed.status, d.status, p.status], [200, 200, 200], 'posted');
  const card = await invokeAgentTool(fyo, 'get_card_clearing', {
    method: 'Card',
  });
  t.deepEqual(
    [(card.result as Any).balance, (card.result as Any).clearingAccount],
    ['9.00', 'Card Clearing'],
    'the sale is on Card Clearing, waiting for its payout'
  );
  t.end();
});

test('agent r218 (r201b S4-1, a regression pin): card clearing and Card’s account in one call work, Card made and placed', async (t) => {
  const f = await company('United States');
  await f.doc.getNewDoc('Location', { name: 'One Go Corner' }).sync();
  const r = await write(f, {
    location: 'One Go Corner',
    cardClearing: { on: true },
    paymentMethods: [{ method: 'Card', account: 'Card Clearing' }],
  });
  t.deepEqual(
    [
      r.cardClearing?.method?.created,
      (await methods(f)).filter((m: string) => m.startsWith('Card')),
    ],
    [true, ['Card → Card Clearing']],
    'made and on the clearing account, in one call'
  );
  t.end();
});

test('agent r218 (r202 S4-3; Product/UX words-r218): method names match whatever their case: "bank" is Bank, "card" is Card (nothing new); "till float" beside a cash "Till Float" is refused; an exact match wins; "TILL FLOAT" beside both is refused, naming both', async (t) => {
  const f = await company('United States');
  await f.doc.getNewDoc('Location', { name: 'Case Corner' }).sync();
  const bank = (
    (await f.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { accountType: 'Bank', isGroup: false },
    })) as Any[]
  )[0].name as string;
  await write(f, {
    location: 'Case Corner',
    paymentMethods: [{ method: 'bank', account: bank }],
  });
  t.deepEqual(
    (await methods(f)).filter((m: string) => /^bank/i.test(m)),
    [`Bank → ${bank}`],
    '"bank" is Bank: placed, no new method'
  );
  await write(f, { cardClearing: { on: true } });
  const before = await methods(f);
  await write(f, { cardClearing: { on: true, method: 'card' } });
  t.deepEqual(await methods(f), before, '"card" is Card: nothing new made');

  await f.doc
    .getNewDoc('PaymentMethod', { name: 'Till Float', type: 'Cash' })
    .sync();
  const asCash = await fails(f, {
    cardClearing: { on: true, method: 'till float' },
  });
  t.deepEqual(
    [
      asCash.details?.reason,
      asCash.details?.asked,
      asCash.message.startsWith(
        'cardClearing.method: "till float" is the existing method "Till Float" (names match whatever their case), which takes cash, so it isn\'t a card method. Card clearing is for card takings only'
      ),
    ],
    ['NOT_A_CARD_METHOD', 'till float', true],
    'a cash method under another case: refused, not made beside it'
  );
  t.ok(
    asCash.message.endsWith('Nothing was changed.') &&
      !(await methods(f)).some((m: string) => m.startsWith('till float')),
    'nothing made'
  );

  // A company that met r202 S4-3 before: both spellings exist.
  await f.doc
    .getNewDoc('PaymentMethod', { name: 'till float', type: 'Bank' })
    .sync();
  await write(f, {
    paymentMethods: [{ method: 'till float', account: bank }],
  });
  t.ok(
    (await methods(f)).includes(`till float → ${bank}`),
    'an exact match wins'
  );
  const both = await fails(f, {
    paymentMethods: [{ method: 'TILL FLOAT', account: bank }],
  });
  t.deepEqual(
    [both.details?.reason, both.details?.matches, both.message],
    [
      'METHOD_AMBIGUOUS',
      ['till float', 'Till Float'],
      'paymentMethods[0].method: "TILL FLOAT" matches two methods, "till float" (card) and "Till Float" (cash). Name the one you mean exactly as it\'s written. Nothing was changed.',
    ],
    'no exact match among several: refused, naming both, never picked'
  );
  // agent r218b (verifier r173 S3-1): card clearing, r202 S4-3's own field.
  const before2 = await methods(f);
  const card = await fails(f, {
    cardClearing: { on: true, method: 'TILL FLOAT' },
  });
  t.deepEqual(
    [card.details?.field, card.details?.reason, card.message, await methods(f)],
    [
      'cardClearing.method',
      'METHOD_AMBIGUOUS',
      'cardClearing.method: "TILL FLOAT" matches two methods, "till float" (card) and "Till Float" (cash). Name the one you mean exactly as it\'s written. Nothing was changed.',
      before2,
    ],
    'card clearing too: refused, naming both, no third spelling made'
  );
  t.end();
});

test('close', async (t) => {
  for (const fyo of opened) await fyo.close();
  t.end();
});
