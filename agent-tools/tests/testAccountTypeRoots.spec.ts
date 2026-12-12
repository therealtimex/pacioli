/**
 * #18 (lead's agent-task team-c5ee5a4d): an account type only under the
 * roots it belongs to (agent-tools/accountTypeRoots.ts). create_account and
 * change_account_type refuse a mismatch; update_inventory_settings checks it
 * again; list_account_type_mismatches shows existing ones and changes none.
 * The charts Pacioli ships for Vietnam (TT133), the standard chart (US,
 * Japan) and India list none. Synthetic companies.
 */
import { Fyo } from 'fyo';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { getTestFyo } from 'tests/helpers';
import fs from 'fs';
import path from 'path';
import { getCOAList } from 'models/baseModels/SetupWizard/SetupWizard';
import { typeRootProblem } from '../accountTypeRoots';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/**
 * Mismatches per chart pack as it ships. core-dev-2's chart task (#1)
 * corrected the upstream ones (ae income tax and zakat, gt Chargeable and
 * Round Off under Asset, id down payment, freight and purchases, ni
 * depreciation, nl equity, provisions and liabilities under Asset). Left:
 * one Stock Adjustment account kept inside inventory under Asset in each of
 * ae ("Handling Difference in Inventory"), gt ("Merma o Ajuste de
 * Inventario - 1.7.9.1") and ni ("Ajuste de Inventarios"), each its pack's
 * stock adjustment account. lead (core2 r9): Stock Adjustment is allowed
 * under Asset too (a contra-inventory account), so every pack lists none.
 */
const PACK_MISMATCHES: Record<string, number> = {
  standardCOA: 0,
  ae: 0,
  ca: 0,
  gt: 0,
  hu: 0,
  id: 0,
  in: 0,
  mx: 0,
  ni: 0,
  nl: 0,
  sg: 0,
  fr: 0,
  vn: 0,
  // #110: the Circular 99 chart (its own file, by pack id).
  'vn-tt99': 0,
  // #89: the US nonprofit chart (its own file, by pack id).
  'us-nonprofit': 0,
  // #104 P0: the homeowners' association chart, typed as it ships.
  'us-hoa': 0,
};
let seq = 0;
const who = { agentId: 'roots-agent', reason: 'account type roots' };
const read = async (
  fyo: Fyo,
  tool: string,
  input: Record<string, unknown> = {}
) => (await invokeAgentTool(fyo, tool, input)).result as Any;
const write = (fyo: Fyo, tool: string, input: Record<string, unknown>) =>
  read(fyo, tool, {
    idempotencyKey: `type-roots-${tool}-${++seq}`,
    ...who,
    ...input,
  });
async function fails(fyo: Fyo, tool: string, input: Record<string, unknown>) {
  try {
    await write(fyo, tool, input);
  } catch (err) {
    if (err instanceof AgentToolError) return err as Any;
    throw err;
  }
  // Not thrown: a test that throws leaves its company open and the run
  // hangs instead of failing.
  return {
    code: 'UNEXPECTED_SUCCESS',
    message: `${tool} unexpectedly succeeded`,
    details: {},
  } as Any;
}
const fields = (err: Any) =>
  (
    (err.details?.issues ?? [{ field: err.details?.field }]) as {
      field: string;
    }[]
  ).map((i) => i.field);

async function company(country: string, chartOfAccounts?: string) {
  const fyo = getTestFyo();
  const options = await resolveSetupWizardOptions(fyo, {
    country,
    companyName: `Roots ${country} Co`,
    fiscalYearStart: '2026-01-01',
    ...(chartOfAccounts ? { chartOfAccounts } : {}),
  });
  await setupInstance(':memory:', options, fyo);
  return fyo;
}
const groupOf = async (fyo: Fyo, rootType: string) =>
  (
    (await fyo.db.getAllRaw('Account', {
      fields: ['name'],
      filters: { isGroup: true, rootType, parentAccount: ['!=', ''] },
      orderBy: 'name',
      order: 'asc',
      limit: 1,
    })) as { name: string }[]
  )[0].name;

let us: Fyo;

test('create_account and change_account_type refuse a type under a root it does not belong to', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = 'test-approver-token-type-roots-00001';
  us = await company('United States');
  const income = await groupOf(us, 'Income');
  const expense = await groupOf(us, 'Expense');
  const err = await fails(us, 'create_account', {
    name: 'Odd Stock (test)',
    parentAccount: income,
    isGroup: false,
    accountType: 'Stock',
  });
  t.deepEqual(
    fields(err),
    ['accountType'],
    'Stock under Income: refused on accountType'
  );
  t.ok(
    /"Odd Stock \(test\)" is under the Income root; an account of type Stock belongs under Asset/.test(
      err.message
    ),
    `naming the account, its root and the type (${err.message})`
  );
  const ok = await write(us, 'create_account', {
    name: 'Freight Charged (test)',
    parentAccount: expense,
    isGroup: false,
    accountType: 'Chargeable',
  });
  t.equal(
    ok.account?.accountType ?? ok.accountType,
    'Chargeable',
    'Chargeable under Expense: made'
  );

  const changed = await fails(us, 'change_account_type', {
    account: 'Freight Charged (test)',
    accountType: 'Receivable',
  });
  t.deepEqual(
    fields(changed),
    ['accountType'],
    'change_account_type to Receivable under Expense: refused'
  );
  const cogs = await write(us, 'change_account_type', {
    account: 'Freight Charged (test)',
    accountType: 'Cost of Goods Sold',
  });
  t.equal(cogs.changed, true, 'to Cost of Goods Sold under Expense: changed');

  // A group made mismatched through the models directly (an imported
  // chart could have one): a child would inherit its type.
  await us.doc
    .getNewDoc('Account', {
      name: 'Odd Group (test)',
      parentAccount: income,
      rootType: 'Income',
      isGroup: true,
      accountType: 'Bank',
    })
    .sync();
  const inherited = await fails(us, 'create_account', {
    name: 'Odd Child (test)',
    parentAccount: 'Odd Group (test)',
    isGroup: false,
  });
  t.ok(
    fields(inherited).includes('accountType') &&
      /inherited from "Odd Group \(test\)"/.test(inherited.message),
    `an inherited type is checked too (${inherited.message})`
  );
});

test('existing mismatches are listed, never changed; update_inventory_settings refuses one', async (t) => {
  const income = await groupOf(us, 'Income');
  await us.doc
    .getNewDoc('Account', {
      name: 'Legacy Stock Under Income (test)',
      parentAccount: income,
      rootType: 'Income',
      isGroup: false,
      accountType: 'Stock',
    })
    .sync();
  const list = await read(us, 'list_account_type_mismatches');
  t.deepEqual(
    list.accounts
      .map((a: Any) => [a.name, a.rootType, a.accountType, a.allowedRoots])
      .sort(),
    [
      ['Legacy Stock Under Income (test)', 'Income', 'Stock', ['Asset']],
      ['Odd Group (test)', 'Income', 'Bank', ['Asset']],
    ],
    'the two made through the models, with the roots their type belongs under'
  );
  t.equal(list.rules.Stock[0], 'Asset', 'and the table used');
  const stillThere = await write(us, 'change_account_type', {
    account: 'Odd Group (test)',
    isGroup: true,
  });
  t.equal(
    stillThere.changed,
    false,
    'an existing mismatch is not refused for the type it already has'
  );
  const sih = await fails(us, 'update_inventory_settings', {
    stockInHand: 'Legacy Stock Under Income (test)',
  });
  t.deepEqual(
    fields(sih),
    ['stockInHand'],
    'a Stock account under Income as stock in hand: refused (the second guard)'
  );
  t.ok(
    /under the Income root/.test(JSON.stringify(sih.details)),
    'naming the root'
  );
});

test('the shipped charts: Vietnam TT133, the standard chart (US, Japan) and India list none', async (t) => {
  for (const [country, chart] of [
    ['Vietnam', 'Vietnam - Hệ thống tài khoản TT133'],
    ['United States', undefined],
    ['Japan', undefined],
    ['India', 'India - Chart of Accounts'],
  ] as const) {
    const fyo = await company(country, chart);
    try {
      const accounts = (await fyo.db.count('Account')) as number;
      const list = await read(fyo, 'list_account_type_mismatches');
      t.deepEqual(
        list.accounts,
        [],
        `${country}${
          chart ? ` (${chart})` : ' (standard chart)'
        }: none of ${accounts} accounts`
      );
    } finally {
      await fyo.close();
    }
  }
});

/** Typed accounts in a chart pack (fixtures/verified) whose root does not fit. */
function packMismatches(tree: Record<string, Any>): string[] {
  const out: string[] = [];
  const walk = (node: Record<string, Any>, root: string) => {
    for (const [name, v] of Object.entries(node)) {
      if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
      if (typeRootProblem(name, v.accountType, root))
        out.push(`${name}: ${String(v.accountType)} under ${root}`);
      walk(v, root);
    }
  };
  for (const root of Object.values(tree))
    if (root?.rootType) walk(root, root.rootType);
  return out;
}

// Every chart pack offered at setup (getCOAList), read from its file with the
// same table: the ones lead named list none; the upstream packs keep their
// own mismatches (inherited from Frappe Books), pinned by count so a change
// is seen. Read statically; tests/testChartPacks.spec.ts sets each one up.
test('the chart packs offered at setup, read from their files', (t) => {
  const counts: Record<string, number> = {};
  for (const coa of getCOAList()) {
    const code = coa.pack ?? (coa.countryCode || 'standardCOA');
    const pack = JSON.parse(
      fs.readFileSync(
        path.join(
          __dirname,
          '..',
          '..',
          'fixtures',
          'verified',
          `${code}.json`
        ),
        'utf8'
      )
    ) as Any;
    counts[code] = packMismatches(pack.tree ?? pack).length;
  }
  t.deepEqual(
    [counts.vn, counts.standardCOA, counts.in],
    [0, 0, 0],
    'Vietnam TT133, the standard chart and India: none'
  );
  t.comment(`upstream packs: ${JSON.stringify(counts)}`);
  t.deepEqual(
    counts,
    PACK_MISMATCHES,
    'each pack as it ships (mismatches pinned by count)'
  );
  t.end();
});

test('cleanup', async () => {
  await us?.close();
});
