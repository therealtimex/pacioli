/**
 * Issue 359, part 5: what the owner reads before saving approval rules
 * (agent-tools/ruleSettings.ts). Each answer is compared with what happens
 * once the same rules are saved. All names and figures are made up (shared
 * rule 9).
 */
import { recordApprovalEvent } from '../approvalEvents';
import { setRulesMemory } from '../keptRules';
import { previewRules, rulesPage } from '../ruleSettings';
import type { RulesPreview } from '../ruleViewTypes';
import type { Company } from './rulesCompany359';
import { rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAY = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const RECEIVE = { ...PAY, paymentType: 'receive' };
const BILL = { schemaName: 'PurchaseInvoice', action: 'submit' };
const ids = (x: RulesPreview['wouldBlock']) => x.requests.map((r) => r.id);
/** From the rules in force, as the page asks. */
const look = async (c: Company, ...rules: Any[]) => {
  const { inForce } = await rulesPage(c.fyo);
  return previewRules(c.fyo, { rules, from: inForce });
};

withCompany('359: what new rules would stop', async (t, c) => {
  const [approved, small, waiting, posted, gone] = [
    await c.sale(900),
    await c.sale(100),
    await c.sale(800),
    await c.sale(700),
    await c.sale(600),
  ];
  const id: Record<string, string> = {};
  for (const n of [approved, small, waiting, posted, gone])
    id[n] = await c.ask(n);
  for (const n of [approved, small, posted, gone]) await c.decide(id[n]);
  await c.post(posted);
  await c.fyo.doc.getDoc('SalesInvoice', gone).then((d) => d.delete());

  const big = rule([c.lan], '500');
  const p = await look(c, big);
  t.deepEqual(ids(p.wouldBlock), [id[approved]], 'approved by the owner');
  t.deepEqual(p.forNobody.requests, [], 'Lan can approve the one that waits');
  t.equal(p.wouldBlock.more, 0);
  t.deepEqual(
    [p.lookBack.looked, p.lookBack.documents, p.lookBack.byRule],
    [5, 4, [{ rule: 'R1', documents: 4, onlyTogether: 0 }]],
    'of 900, 800, 700 and 600, not 100'
  );
  t.equal((await rulesPage(c.fyo)).state, 'none', 'nothing is kept');

  await c.rules(big);
  t.equal(
    await told(() => c.post(approved)),
    'APPROVAL_RULES_NOT_MET BEFORE_RULES',
    'so'
  );
  await c.post(small);
  t.deepEqual(
    ids((await look(c, big)).wouldBlock),
    [],
    'stopped before already: not by these rules'
  );
  const both = await look(c, big, rule([c.minh], '700'));
  t.deepEqual(both.nobodyInAll, [
    { schemaName: 'SalesInvoice', action: 'submit', rules: ['R1', 'R2'] },
  ]);
  t.deepEqual(ids(both.forNobody), [id[waiting]], 'waits, and for nobody');
  t.equal(await told(() => c.decide(id[waiting], c.lan)), 'accepted');
  const after = await look(c, big, rule([c.minh], '700'));
  t.deepEqual(
    ids(after.wouldBlock),
    [id[waiting]],
    'Lan’s alone is not enough'
  );
});

withCompany('359: what new rules can’t stop any more', async (t, c) => {
  const [left, lapsed, elsewhere] = [
    await c.sale(900),
    await c.sale(800),
    await c.sale(700),
  ];
  const id: Record<string, string> = {};
  for (const n of [left, lapsed, elsewhere]) {
    id[n] = await c.ask(n);
    await c.decide(id[n]);
  }
  await recordApprovalEvent(c.fyo, {
    approval: id[lapsed],
    kind: 'lapsed',
    schemaName: 'SalesInvoice',
    name: lapsed,
  } as Any);
  // Cancelled since, whoever did it.
  await c
    .knex('SalesInvoice')
    .where({ name: elsewhere })
    .update({ submitted: true, cancelled: true });
  const big = rule([c.lan], '500');
  t.deepEqual(ids((await look(c, big)).wouldBlock), [id[left]]);

  // Rules that share nobody: said once, by the preview that brings them.
  const waiting = await c.ask(await c.sale(950));
  const two = [big, rule([c.minh], '500')];
  t.deepEqual(ids((await look(c, ...two)).forNobody), [waiting]);
  await c.rules(...two);
  t.deepEqual(
    ids((await look(c, ...two, rule([c.lan], '9000'))).forNobody),
    [],
    'nobody could before either'
  );
});

withCompany('359: each document once in the look back', async (t, c) => {
  const id = await c.ask(await c.sale(900));
  const [row] = await c.knex('AgentApproval').where({ name: id });
  await c.knex('AgentApproval').insert({ ...row, name: 'APPR-EARLIER' });
  const batch = await c.askAll(await c.sale(800), await c.sale(700));
  await c.decideAll(batch.id, 'owner', 'reject');
  const { looked, documents } = (await look(c, rule([c.lan], '500'))).lookBack;
  t.deepEqual(
    [looked, documents],
    [1, 1],
    'asked twice counts once, a rejected batch not at all'
  );
});

withCompany('359: a preview leaves nothing behind', async (t, c) => {
  const id = await c.ask(await c.sale(900));
  const copies: string[] = [];
  setRulesMemory({
    read: () => copies.at(-1) ?? null,
    write: (_, text) => void copies.push(text),
  });
  try {
    const left = async () => {
      const count = async (table: string) => (await c.knex(table)).length;
      const [request] = await c.knex('AgentApproval').where({ name: id });
      return {
        need: await c
          .knex('SingleValue')
          .where({ fieldname: 'minAppVersion' })
          .select('value'),
        needHere: c.fyo.singles.SystemSettings?.minAppVersion || null,
        copies: copies.length,
        versions: await count('ApprovalRuleSet'),
        actions: await count('ApproverAction'),
        countedFor: request.countedFor || null,
      };
    };
    const before = await left();
    t.deepEqual(
      [before.needHere, before.copies, before.versions, before.countedFor],
      [null, 0, 0, null]
    );
    const big = rule([c.lan], '500');
    t.equal((await look(c, big)).lookBack.documents, 1);
    t.deepEqual(await left(), before, 'as it was');
    await c.rules(big);
    const saved = await left();
    t.ok(saved.needHere && saved.need.length, 'saving asks for the version');
    t.deepEqual([saved.copies, saved.versions], [1, 1], 'and keeps a copy');
    t.ok(saved.actions > before.actions && saved.countedFor, 'and the rest');
  } finally {
    setRulesMemory(null);
  }
});

withCompany('359: a batch that new rules would stop', async (t, c) => {
  const [a, b] = [await c.sale(100), await c.sale(900)];
  const batch = await c.askAll(a, b);
  t.deepEqual((await look(c, rule([c.lan], '500'))).forNobody.requests, []);
  await c.decideAll(batch.id);
  const { requests } = (await look(c, rule([c.lan], '500'))).wouldBlock;
  t.deepEqual(requests, [
    { kind: 'batch', id: batch.id, schemaName: 'SalesInvoice', name: b },
  ]);
});

withCompany('359: rules that nobody can meet together', async (t, c) => {
  const nobody = async (...rules: Any[]) =>
    (await look(c, ...rules)).nobodyInAll.map((x) => [
      x.schemaName,
      x.action,
      x.rules.join(' '),
    ]);
  // Issue 375: an entry that pays is a payment made too.
  t.deepEqual(await nobody(rule([c.lan], '1', PAY), rule([c.minh], '2', PAY)), [
    ['Payment', 'submit', 'R1 R2'],
    ['JournalEntry', 'submit', 'R1 R2'],
  ]);
  t.deepEqual(
    await nobody(rule([c.lan], '1', PAY), rule([c.minh], '2', RECEIVE)),
    [['JournalEntry', 'submit', 'R1 R2']],
    'money out, money in: never both in a payment; an entry can do both'
  );
  t.deepEqual(
    await nobody(rule([c.lan, 'owner'], '1', PAY), rule(['owner'], '2', PAY)),
    [],
    'the owner is in both'
  );
  t.deepEqual(
    await nobody(
      rule([c.lan], '1', { schemaName: 'any', action: 'submit' }),
      rule([c.minh], '2', BILL)
    ),
    [['PurchaseInvoice', 'submit', 'R1 R2']],
    '“any” covers bills too'
  );
  const refund = [rule([c.lan], '1', PAY), rule([c.minh], '2')];
  t.equal((await look(c, ...refund)).tillNobodyInAll, null, 'no till here');
  const [{ name: location }] = (await c.fyo.db.getAllRaw('Location', {
    fields: ['name'],
  })) as { name: string }[];
  await c.tool('set_till_settings', {
    till: 'Main till',
    customer: 'Buyer',
    location,
  });
  t.ok((await rulesPage(c.fyo)).hasTill);
  t.deepEqual((await look(c, ...refund)).tillNobodyInAll, ['R1', 'R2']);
  const cancel = { schemaName: 'SalesInvoice', action: 'cancel' };
  t.equal(
    (await look(c, rule([c.lan], '1', cancel), rule([c.minh], '2')))
      .tillNobodyInAll,
    null,
    'nor does it cancel'
  );
  t.equal(
    (await look(c, rule([c.lan], '1', BILL), rule([c.minh], '2')))
      .tillNobodyInAll,
    null,
    'a till has no bills'
  );
});

withCompany('359: added up over days, in the look back', async (t, c) => {
  for (const total of [300, 300, 100]) await c.ask(await c.sale(total));
  const p = await look(c, { ...rule([c.lan], '500'), together: 30 });
  t.deepEqual(p.lookBack.byRule, [
    { rule: 'R1', documents: 2, onlyTogether: 2 },
  ]);
  const none = await look(c, rule([c.lan], '500'));
  t.deepEqual(none.lookBack.byRule, [
    { rule: 'R1', documents: 0, onlyTogether: 0 },
  ]);
});

withCompany('359: a preview among 20,000 requests', async (t, c) => {
  const id = await c.ask(await c.sale(900));
  const [row] = await c.knex('AgentApproval').where({ name: id });
  const COPIES = 20_000;
  await c.knex.transaction(async (trx: Any) => {
    for (let i = 0; i < COPIES; i += 40)
      await trx('AgentApproval').insert(
        Array.from({ length: 40 }, (_, k) => ({
          ...row,
          name: `APPR-X-${i + k}`,
          referenceName: `SINV-X-${i + k}`,
          status: i % 80 ? 'pending' : 'rejected',
        }))
      );
  });
  // How many requests each read of the look back brings.
  const read: number[] = [];
  const db = c.fyo.db as Any;
  const getAllRaw = db.getAllRaw;
  db.getAllRaw = async (table: string, options: Any) => {
    const rows = await getAllRaw.call(db, table, options);
    if (table === 'AgentApproval' && options?.filters?.created)
      read.push(rows.length);
    return rows;
  };
  const start = Date.now();
  const p = await look(c, rule([c.lan], '500')).finally(
    () => (db.getAllRaw = getAllRaw)
  );
  const took = Date.now() - start;
  t.equal(Math.max(...read), 2001, 'no more are read, so it is quick');
  t.ok(p.lookBack.cut, `the latest only: ${p.lookBack.looked}`);
  t.equal(p.lookBack.looked, 2000);
  t.comment(`a preview among ${COPIES} requests: ${took} ms`);
  // Only against one that never ends: GitHub's machines can take five times as
  // long as ours (8,140 ms at v0.4.73). What keeps it quick is checked above.
  t.ok(took < 30_000, `${took} ms`);
});
