/**
 * Issue 365: what an unsigned sign-in approved, before anything tried to post
 * it, so that no lapse is written down yet. Asked for again, a new request is
 * made, and the old one isn't handed back as approved. New rules don't count
 * it among what they would stop. What took effect with its approval stays.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-explicit-any */
import { invokeAgentTool } from '../invoke';
import { previewRules, rulesPage } from '../ruleSettings';
import { Company, rule, withCompany } from './rulesCompany359';

const unsign = ({ knex }: Company, id: string) =>
  knex('ApproverCredential')
    .where({ name: id })
    .update({ keyId: null, signature: null });
const written = async ({ fyo }: Company, id: string) =>
  (
    await fyo.db.getAllRaw('AgentApprovalEvent', {
      fields: ['kind'],
      filters: { approval: id, kind: 'lapsed' },
    })
  ).length;

withCompany('365: one approval, asked again before any post', async (t, c) => {
  const { lan, minh } = c;
  const name = await c.sale(100);
  const a = await c.ask(name);
  await c.decide(a, lan);
  await unsign(c, lan);
  t.equal(await written(c, a), 0, 'nothing written down yet');
  t.equal((await c.view(a)).effectiveStatus, 'lapsed', 'it reads lapsed');
  const again = await c.ask(name);
  t.notEqual(again, a, 'asking again makes a new request');
  t.equal((await c.view(again)).status, 'pending', 'which waits');
  await c.decide(again, minh);
  await c.post(name);
  t.ok(await c.posted(name), 'and posts once Minh approves');
});

withCompany('365: a batch, asked again before any post', async (t, c) => {
  const { lan, minh } = c;
  const names = [await c.sale(100), await c.sale(200)];
  const first = await c.askAll(...names);
  await c.decideAll(first.id, lan);
  await unsign(c, lan);
  t.equal(await written(c, first.id), 0, 'nothing written down yet');
  const again = await c.askAll(...names);
  t.notEqual(again.id, first.id, 'asking again makes a new batch');
  await c.decideAll(again.id, minh);
  await c.tool('submit_batch', { batchId: again.id });
  for (const n of names) t.ok(await c.posted(n), `${n} posts`);
});

withCompany('365: what new rules would stop', async (t, c) => {
  const { fyo, lan, minh } = c;
  const a = await c.ask(await c.sale(900));
  await c.decide(a, lan);
  const stopped = async () => {
    const { inForce } = await rulesPage(fyo);
    const p = await previewRules(fyo, {
      rules: [rule([minh], '500')],
      from: inForce,
    });
    return p.wouldBlock.requests.map((r) => r.id);
  };
  t.deepEqual(await stopped(), [a], 'approved, and not by whom they name');
  await unsign(c, lan);
  t.equal(await written(c, a), 0, 'nothing written down yet');
  t.deepEqual(await stopped(), [], 'it posts nothing: nothing to stop');
});

withCompany('365: a budget stays official', async (t, c) => {
  const { lan } = c;
  await c.tool('set_budget', {
    name: 'Plan 2026',
    fromDate: '2026-01-01',
    toDate: '2026-12-31',
    annual: [{ account: await c.leaf({ rootType: 'Income' }), amount: '1200' }],
  });
  const a = await c.ask('Plan 2026', 'Budget');
  await c.decide(a, lan);
  const now = async () => {
    const { result } = await invokeAgentTool(c.fyo, 'get_budgets', {});
    const [b] = (result as any).budgets;
    return [b.status, b.request.id, b.request.lapsed];
  };
  t.deepEqual(await now(), ['official', a, false], 'official when approved');
  await unsign(c, lan);
  t.deepEqual(await now(), ['official', a, false], 'and its request is used');
});
