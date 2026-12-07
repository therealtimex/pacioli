/** #82: redemption counts own only the switches they make. Synthetic books. */
import { Doc } from 'fyo/model/doc';
import { Invoice } from '../Invoice/Invoice';
import { ModelNameEnum } from 'models/types';
import { invokeAgentTool } from 'agent-tools/invoke';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { parseCalendarDate } from 'utils/dates';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);
let seq = 0;

async function program(name: string, maximumUse = 0) {
  const lp = fyo.doc.getNewDoc(ModelNameEnum.LoyaltyProgram, {
    name,
    isEnabled: true,
    maximumUse,
    fromDate: parseCalendarDate('2026-01-01'),
    toDate: parseCalendarDate('2026-12-31'),
    expiryDuration: 365,
    expenseAccount: 'Usage Loyalty Expense',
  });
  await lp.append('collectionRules', {
    tierName: 'Member',
    collectionFactor: 1,
    minimumTotalSpent: 0,
  });
  await lp.sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name, role: 'Customer' })
    .sync();
  const party = await fyo.doc.getDoc(ModelNameEnum.Party, name);
  await party.setAndSync('loyaltyProgram', name);
  return lp;
}

async function sale(party: string, redeem = 0, date = '2026-06-15') {
  const inv = fyo.doc.getNewDoc(ModelNameEnum.SalesInvoice, {
    account: 'Debtors',
    party,
    date: parseCalendarDate(date),
  }) as Invoice;
  await inv.set('party', party);
  await inv.append('items', { item: 'Usage Lamp', quantity: 1, rate: 100 });
  if (redeem) {
    await inv.set('redeemLoyaltyPoints', true);
    await inv.set('loyaltyPoints', redeem);
  }
  await inv.sync();
  await inv.submit();
  return inv;
}

const entries = (invoice: string) =>
  fyo.db.getAllRaw(ModelNameEnum.LoyaltyPointEntry, {
    fields: ['name', 'invoice', 'loyaltyPoints', 'postingDate', 'expiryDate'],
    filters: { invoice },
    orderBy: 'name',
    order: 'asc',
  });
const state = async (lp: Doc) => {
  const stored = await fyo.db.get(ModelNameEnum.LoyaltyProgram, lp.name!);
  return [Number(stored.used), Boolean(stored.isEnabled)];
};
const read = async (tool: string, input: Record<string, unknown>) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (await invokeAgentTool(fyo, tool, input)).result as any;
const update = (name: string, fields: Record<string, unknown>) =>
  read('update_loyalty_program', {
    name,
    ...fields,
    idempotencyKey: `loyalty-usage-${++seq}`,
    agentId: 'usage-agent',
    reason: 'synthetic usage regression',
  });

function earning(t: test.Test, actual: unknown, reason: string | null) {
  const result = actual as
    | { eligible?: boolean; reason?: string; message?: string }
    | undefined;
  t.equal(result?.eligible, reason === null, 'earning eligibility');
  t.equal(result?.reason, reason, `reason ${reason ?? 'eligible'}`);
  t.ok(
    result?.message && !result.message.includes('_'),
    'explanation in words'
  );
  if (reason === 'PROGRAM_USED_UP')
    // Product/UX #82 S4 1 (lead r103): the limit in redemptions.
    t.equal(
      result?.message,
      'This loyalty program is used up: it has been redeemed as many times as it allows; invoices earn no points.',
      'used up: redeemed as many times as it allows'
    );
}

test('usage: masters', async (t) => {
  await fyo.doc
    .getNewDoc(ModelNameEnum.Item, {
      name: 'Usage Lamp',
      rate: 100,
      for: 'Both',
    })
    .sync();
  await fyo.doc
    .getNewDoc(ModelNameEnum.Account, {
      name: 'Usage Loyalty Expense',
      rootType: 'Expense',
      parentAccount: 'Indirect Expenses',
      isGroup: false,
    })
    .sync();
  t.pass('synthetic masters');
});

for (const [name, max, disabled] of [
  ['Switched Off', 0, true],
  ['Used Up', 1, false],
  ['Switched Off And Used Up', 1, true],
] as const) {
  test(`usage: ${name} posts without earning and explains why`, async (t) => {
    const lp = await program(name, max);
    const old = await sale(name);
    const before = await entries(old.name!);
    if (max) await lp.setAndSync('used', max);
    if (disabled) await lp.setAndSync('isEnabled', false);
    const inv = await sale(name);
    t.equal(Boolean(inv.submitted), true, 'invoice posted');
    const rows = (await fyo.db.getAllRaw('AccountingLedgerEntry', {
      fields: ['debit', 'credit'],
      filters: { referenceName: inv.name! },
    })) as { debit: string; credit: string }[];
    t.equal(rows.length, 2, 'usual invoice rows');
    const sum = (key: 'debit' | 'credit') =>
      rows.reduce((a, r) => a.add(fyo.pesa(r[key] ?? 0)), fyo.pesa(0));
    t.ok(sum('debit').eq(sum('credit')), 'ledger balanced');
    t.equal((await entries(inv.name!)).length, 0, 'no earning entry');
    t.deepEqual(
      await entries(old.name!),
      before,
      'existing posted earning is unchanged'
    );
    const reason = disabled ? 'PROGRAM_DISABLED' : 'PROGRAM_USED_UP';
    earning(t, (await read('get_loyalty_program', { name })).earning, reason);
    earning(
      t,
      (await read('get_customer_loyalty', { party: name, asOf: '2026-06-15' }))
        .earning,
      reason
    );
  });
}

test('usage: cancelling below a limit preserves a manual switch-off', async (t) => {
  const lp = await program('Manual Below Limit', 3);
  await sale(lp.name!);
  const redemption = await sale(lp.name!, 10);
  await lp.setAndSync('isEnabled', false);
  await redemption.cancel();
  t.deepEqual(
    await state(lp),
    [0, false],
    'one use returned, manual switch remains off'
  );
});

test('usage: a redemption cannot take ownership of an already disabled program', async (t) => {
  const lp = await program('Manual At Limit', 1);
  await sale(lp.name!);
  await lp.setAndSync('isEnabled', false);
  const redemption = await sale(lp.name!, 10);
  await redemption.cancel();
  t.deepEqual(
    await state(lp),
    [0, false],
    'manual switch remains off after crossing the limit'
  );
});

test('usage: an automatic switch-off survives reload and cancelling returns one use', async (t) => {
  let lp = await program('Automatic Limit', 2);
  await sale(lp.name!);
  const first = await sale(lp.name!, 10);
  const second = await sale(lp.name!, 10);
  t.deepEqual(await state(lp), [2, false], 'last use switches off');
  const debit = await entries(second.name!);
  t.equal(
    Number(debit[0]?.loyaltyPoints),
    -10,
    'the last redemption was recorded'
  );
  fyo.doc.removeFromCache(ModelNameEnum.LoyaltyProgram, lp.name!);
  lp = await fyo.doc.getDoc(ModelNameEnum.LoyaltyProgram, 'Automatic Limit');
  await first.cancel();
  t.deepEqual(
    await state(lp),
    [1, true],
    'cancelling either redemption frees one use and re-enables'
  );
  await second.cancel();
  t.deepEqual(
    await state(lp),
    [0, true],
    'the second cancel returns the other use'
  );
});

test('usage: an explicit disable after automatic switch-off wins (agent tool)', async (t) => {
  const lp = await program('Manual After Automatic', 1);
  await sale(lp.name!);
  const redemption = await sale(lp.name!, 10);
  t.deepEqual(await state(lp), [1, false], 'automatically disabled');
  const reads = async () => [
    (await read('get_loyalty_program', { name: lp.name! })).earning,
    (
      await read('get_customer_loyalty', {
        party: lp.name!,
        asOf: '2026-06-15',
      })
    ).earning,
  ];
  for (const e of await reads()) {
    earning(t, e, 'PROGRAM_USED_UP');
  }
  await update(lp.name!, { enabled: false });
  for (const e of await reads()) {
    earning(t, e, 'PROGRAM_DISABLED');
  }
  await redemption.cancel();
  t.deepEqual(
    await state(lp),
    [0, false],
    'even false to false records manual intent'
  );
});

for (const enabled of [true, false]) {
  test(`usage: unlimited redemption counts preserve enabled=${enabled}`, async (t) => {
    const lp = await program(`Unlimited ${enabled}`);
    await sale(lp.name!);
    await lp.setAndSync('isEnabled', enabled);
    const first = await sale(lp.name!, 10);
    const second = await sale(lp.name!, 10);
    t.deepEqual(
      await state(lp),
      [2, enabled],
      'redemption counts cannot switch an unlimited program'
    );
    await first.cancel();
    t.deepEqual(
      await state(lp),
      [1, enabled],
      'one use returned without switching'
    );
    await second.cancel();
    t.deepEqual(
      await state(lp),
      [0, enabled],
      'all uses returned without switching'
    );
  });
}

test('usage: changing a limit does not let a later cancel undo the configuration', async (t) => {
  const lp = await program('Changed Limit', 1);
  await sale(lp.name!);
  const redemption = await sale(lp.name!, 10);
  await update(lp.name!, { maximumUse: 3 });
  await redemption.cancel();
  t.deepEqual(await state(lp), [0, false], 'changed configuration stays off');
});

test('usage: old disabled programs without switch provenance stay disabled', async (t) => {
  const lp = await program('Old Disabled', 1);
  await sale(lp.name!);
  const redemption = await sale(lp.name!, 10);
  // The legacy record has no reason for its disabled flag. Do not infer one.
  await lp.setAndSync('disabledByUsage', false);
  fyo.doc.removeFromCache(ModelNameEnum.LoyaltyProgram, lp.name!);
  await redemption.cancel();
  const stored = await fyo.doc.getDoc(
    ModelNameEnum.LoyaltyProgram,
    'Old Disabled'
  );
  t.deepEqual(
    await state(stored),
    [0, false],
    'unknown legacy intent is preserved'
  );
});

test('usage: earning explanations use the invoice date and leave old entries intact', async (t) => {
  const lp = await program('Back Dated');
  earning(
    t,
    (await read('get_loyalty_program', { name: lp.name!, asOf: '2025-12-31' }))
      .earning,
    'PROGRAM_NOT_STARTED'
  );
  earning(
    t,
    (await read('get_loyalty_program', { name: lp.name!, asOf: '2027-01-01' }))
      .earning,
    'PROGRAM_ENDED'
  );
  earning(
    t,
    (await read('get_loyalty_program', { name: lp.name!, asOf: '2026-12-31' }))
      .earning,
    null
  );
  const inv = await sale(lp.name!, 0, '2026-12-31');
  const old = await entries(inv.name!);
  t.equal(old.length, 1, 'last day still earns when posted later (#60)');
  t.equal(
    String(old[0]?.expiryDate),
    '2027-12-31',
    'expiry stays relative to invoice date'
  );
  await lp.setAndSync('isEnabled', false);
  t.deepEqual(
    await entries(inv.name!),
    old,
    'switching off changes no posted entry'
  );
  const listed = await read('list_loyalty_programs', { includeDisabled: true });
  earning(
    t,
    listed.loyaltyPrograms.find(
      (p: { name: string }) => p.name === 'Switched Off'
    ).earning,
    'PROGRAM_DISABLED'
  );
});

closeTestFyo(fyo, __filename);
