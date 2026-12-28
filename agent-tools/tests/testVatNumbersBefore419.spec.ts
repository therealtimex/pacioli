/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 419: a company whose accounts for VAT got their numbers from the owner.
 * Before that no version showed a return, so none has figures "before".
 * Synthetic company.
 */
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { BOTH, JUNE, owner, TOKEN, unnumberedCompany } from './vatNumbers419';
import { at, updatedAt } from './vatReturnMoment';

type Any = any;

test('no version showed a return before the accounts had numbers', async (t) => {
  // Posted on the 10th, updated on the 12th, numbers given on the 14th.
  const [posted, updated, given, later] = [10, 12, 14, 16].map(
    (d) => `2026-12-${d}T03:00:00.000Z`
  );
  const fyo = getTestFyo();
  await at(posted, () => unnumberedCompany(fyo));
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const { give, preview, save } = owner(fyo);
  await save({
    vatMethod: { method: 'deduction', effectiveFrom: '2026-01-01' },
  });
  const said = async () => {
    const { result } = await invokeAgentTool(fyo, 'get_vat_return', {
      period: '2026-08',
    });
    return !!(result as Any).changes;
  };
  const choice = { numbers: BOTH, lastReturn: JUNE };
  const out = await at(given, async () => {
    const { state } = await preview(choice);
    return give({ ...choice, state });
  });
  t.equal(out?.status ?? 200, 200, JSON.stringify(out).slice(0, 300));
  await updatedAt(fyo, later);
  t.equal(await said(), true, 'given before the update: one could be shown');
  await updatedAt(fyo, updated);
  t.equal(await said(), false, 'given after it: none could');
  closeTestFyo(fyo, __filename);
  t.end();
});
