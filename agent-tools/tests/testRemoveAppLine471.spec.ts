/**
 * Issue 497: a payment app's transaction is several bank lines (gross, fee,
 * payout), and remove_bank_line takes them out together or not at all.
 *
 * Synthetic data only (shared rule 9).
 */
import fs from 'fs';
import path from 'path';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { AgentToolError } from '../errors';
import { invokeAgentTool } from '../invoke';

const fyo = getTestFyo();
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
let n = 0;
const write = async (tool: string, a: Any): Promise<Any> =>
  (
    await invokeAgentTool(fyo, tool, {
      idempotencyKey: `removeapp471-${++n}-abcdefgh`,
      agentId: 'sample-agent',
      reason: 'the wrong file',
      ...a,
    })
  ).result;
const lines = (): Promise<Any[]> =>
  fyo.db.getAllRaw('BankStatementLine', {
    fields: ['name', 'externalId', 'kind', 'statement'],
    orderBy: 'name',
  });

test('a payment app: its transaction goes as a whole', async (t) => {
  const options = await resolveSetupWizardOptions(fyo, {
    country: 'United States',
    companyName: 'Example Removal Co',
    fiscalYearStart: '2026-01-01',
  });
  await setupInstance(':memory:', options, fyo);
  for (const [name, parentAccount, accountType] of [
    ['PayPal', 'Bank Accounts', 'Bank'],
    ['Checking', 'Bank Accounts', 'Bank'],
    ['Payment App Fees', 'Indirect Expenses', ''],
  ])
    await fyo.doc
      .getNewDoc('Account', {
        name,
        parentAccount,
        rootType: await fyo.getValue('Account', parentAccount, 'rootType'),
        isGroup: false,
        accountType,
      })
      .sync();
  const file = {
    account: 'PayPal',
    layout: 'paypal',
    content: fs.readFileSync(
      path.join(__dirname, 'fixtures/payment-apps/paypal-synthetic.csv'),
      'utf8'
    ),
    feeAccount: 'Payment App Fees',
    transferAccount: 'Checking',
  };
  const first = await write('import_bank_statement', file);
  const before = await lines();
  const fee = before.find((l) => l.kind === 'Fee')!;
  const whole = before
    .filter((l) => l.externalId === fee.externalId)
    .map((l) => l.name as string);
  t.ok(whole.length > 1, 'a payment and its fee');
  try {
    await write('remove_bank_line', { lines: [fee.name] });
    t.fail('the fee went alone');
  } catch (e) {
    if (!(e instanceof AgentToolError)) throw e;
    t.ok(e.message.includes('Its lines go together'), e.message);
    t.deepEqual(
      e.details?.others,
      whole.filter((name) => name !== fee.name),
      'all the others are named'
    );
  }
  t.deepEqual(await lines(), before, 'nothing is gone');
  await write('remove_bank_line', { lines: whole });
  t.equal((await lines()).length, before.length - whole.length);

  // The same export again brings back these, and no others.
  const again = await write('import_bank_statement', file);
  const names = (list: Any[]) => list.map((l) => l.name as string).sort();
  t.deepEqual(names(again.broughtBack), [...whole].sort());
  t.deepEqual(names(again.createdLines), [...whole].sort());
  t.deepEqual(names(await lines()), names(before));
  await write('remove_bank_line', { statement: again.statement });
  await write('remove_bank_line', { statement: first.statement });
  t.deepEqual(await lines(), []);
});

closeTestFyo(fyo, __filename);
