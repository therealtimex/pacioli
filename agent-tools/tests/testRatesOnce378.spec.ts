/**
 * Issue 378, A.3 to A.5: what a refusal says where no rate counts yet; a
 * document judged again as it posts, at the rate of that day; and once per
 * company file, the moment the rules began to count so. All names and figures
 * are made up (shared rule 9).
 */
import { readFileSync } from 'fs';
import path from 'path';
import test from 'tape';
import { RUNNING } from 'backend/database/neededVersion';
import { Version } from 'utils/version';
import { RATES_NEED } from '../needVersion';
import { rulesInForce } from '../ruleJudgement';
import { ratesCountedSince } from '../ruleRatesOnce';
import { onDevice, setUp } from './euroCompany378';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
import type { Company } from './rulesCompany359';
import { DAY, refusal, rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const MARK = { source: 'pacioli:issue-378', kind: 'SettingChanged' };

/** Sales to a customer in EUR, beside `setUp`'s books' rate of 30. */
const sales = async (c: Company) => {
  await c.tool('create_party', {
    name: 'Euro Buyer',
    role: 'Customer',
    currency: 'EUR',
  });
  const euro = (total: number, exchangeRate: string) =>
    c.sale(total, { party: 'Euro Buyer', exchangeRate });
  /** Approved by the owner and posted, so that it gives its rate. */
  const post = async (total: number, rate: string) => {
    const name = await euro(total, rate);
    await c.decide(await c.ask(name));
    await c.post(name);
    return name;
  };
  return { euro, post };
};

withCompany('378: two rules that nobody can meet both', async (t, c) => {
  await setUp(c);
  const { euro } = await sales(c);
  await c.rules(rule([c.lan], '1000'), rule(['owner'], '10000'));
  const name = await euro(1, '30');
  const said = await refusal(() => c.ask(name));
  t.equal(said.details?.reason, 'NOBODY_CAN_APPROVE');
  t.ok(
    said.message.includes(
      'no EUR rate yet that counts for approval rules R1'
    ) &&
      said.message.includes(
        'Tell the owner: add the owner to rule R1, or Lan to rule R2.'
      ),
    said.message
  );
  await c.rules(rule([c.lan, 'owner'], '1000'), rule(['owner'], '10000'));
  await c.decide(await c.ask(name));
  await c.post(name);
  t.ok(await c.posted(name), 'with the owner in both, the first one posts');
  const next = await c.request(await euro(2, '30'));
  t.equal(next.approval.rulesApply, undefined, 'and it was once');
});

withCompany('378: the rate rose before it posts', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  const { euro, post } = await sales(c);
  await c.rules(rule(['owner'], '1000'));
  const [name, later] = [await euro(33, '30'), await euro(33, '30')];
  for (const n of [name, later]) await c.decide(await c.ask(n), c.lan);
  await post(1, '30.30');
  await c.post(name);
  t.ok(await c.posted(name), 'one percent higher: it posts');
  const from = await post(1, '33');
  const said = await refusal(() => c.post(later));
  t.deepEqual(
    [said.code, said.details?.reason, said.details?.booksRate],
    [
      'APPROVAL_RULES_NOT_MET',
      'NOT_MET',
      {
        currency: 'EUR',
        rate: '33.00',
        document: {
          schemaName: 'SalesInvoice',
          name: from,
          date: DAY,
        },
      },
    ]
  );
  t.ok(
    said.message.includes(
      `The books' rate of EUR is now 33.00 for 1 EUR (SalesInvoice ${from})`
    ) && said.message.includes('Change nothing, also not its rate'),
    said.message
  );
  t.notOk(/before this version/.test(said.message), said.message);
  t.notOk(await c.posted(later));
  await c.decide(await c.ask(later));
  await c.post(later);
  t.ok(await c.posted(later), 'approved again by the owner, it posts');
});

withCompany('378: approved before this version', async (t, c) => {
  const { thirty } = await setUp(c);
  await thirty();
  const { euro, post } = await sales(c);
  await c.rules({ ...rule(['owner'], '1000'), together: 7 });
  const approve = async (n: number) => {
    const name = await euro(n, '30');
    await c.decide(await c.ask(name), c.lan);
    return name;
  };
  const first = await approve(20);
  const [second, third] = [await approve(6), await approve(5)];
  await c.post(first);
  // Above all of them, but none by itself comes near the limit.
  await c.rules(
    { ...rule(['owner'], '1000'), together: 7 },
    rule(['owner'], '1000', { schemaName: 'SalesInvoice', action: 'cancel' })
  );
  await c.rules({ ...rule(['owner'], '1000'), together: 7 });
  t.equal(
    await told(() => c.post(second)),
    'accepted',
    'below the limit with the first'
  );
  await post(1, '33');
  // 20, 6 and 5 EUR at 33 are 1,023.
  const [last] = await c
    .knex('ApprovalRuleSet')
    .orderBy('version', 'desc')
    .limit(1);
  t.ok(last, 'the rules in force');
  const said = await refusal(() => c.post(third));
  t.equal(said.details?.reason, 'NOT_MET', 'it is added up again');
});

withCompany('378: added up again once, by the mark', async (t, c) => {
  const { thirty, entry, eur } = await setUp(c);
  await thirty();
  const { euro, post } = await sales(c);
  await c.rules({
    ...rule(
      ['owner'],
      '1000',
      { schemaName: 'SalesInvoice', action: 'submit' },
      { schemaName: 'JournalEntry', action: 'submit' }
    ),
    together: 7,
  });
  const approve = async (n: number) => {
    const name = await euro(n, '30');
    await c.decide(await c.ask(name), c.lan);
    return name;
  };
  await approve(20);
  const [second, third] = [await approve(6), await approve(5)];
  // Beside a sale in USD, an entry of the same customer's in EUR: 990.
  const lent = await entry(eur('Euro Loan', 'Debit', 20, '30'), {
    account: await c.leaf({ accountType: 'Receivable' }),
    credit: '600.00',
    party: 'Buyer',
  });
  await c.decide(await c.ask(lent, 'JournalEntry'), c.lan);
  const plain = await c.sale(390);
  await c.decide(await c.ask(plain), c.lan);
  await post(1, '33');
  t.equal(
    await told(() => c.post(second)),
    'accepted',
    'under these rules it was judged with what came before it'
  );
  // As an older version left it: the mark comes after the decision.
  await c.knex('AuditRecord').where(MARK).delete();
  const said = await refusal(() => c.post(third));
  t.equal(said.details?.reason, 'NOT_MET');
  t.equal(
    said.details?.countsSince,
    `${RATES_NEED}: documents in another currency at the books' rate`
  );
  t.ok(
    said.message.includes(
      "approved before this version counted documents in another currency at the books' rate"
    ),
    said.message
  );
  t.equal(
    await told(() => c.post(plain)),
    'accepted',
    'not one in USD, now 1,050'
  );
});

withCompany('378: a batch at two rates posts whole', async (t, c) => {
  await setUp(c);
  const { euro } = await sales(c);
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device } = await owner.first();
  await signer(c, device).save([{ ...rule(['owner'], '3100'), passkey: true }]);
  const given = await euro(1, '30');
  await onDevice(owner, device, await c.ask(given));
  await c.post(given);
  const names = [await euro(10, '32'), await euro(100, '30')];
  const { batch } = await c.tool('request_batch_approval', {
    documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
  });
  // Neither is above the limit, so the approver key is enough.
  await c.decideAll(batch.id);
  const out = await c.tool('submit_batch', { batchId: batch.id });
  t.equal(out.complete, true, 'the first one’s 32 doesn’t hold the second');
  // On its own that is what happens: 100 EUR at 32 are above 3,100.
  const alone = await c.request(await euro(100, '30'));
  t.equal(Number(alone.approval.counted?.amount), 3200);
});

withCompany('378: no rate yet, under a passkey', async (t, c) => {
  await setUp(c);
  const { euro } = await sales(c);
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device } = await owner.first();
  await signer(c, device).save([{ ...rule(['owner'], '1000'), passkey: true }]);
  const fresh = await c.request(await euro(1, '30'));
  const no = await refusal(() => c.decide(fresh.approval.id, c.lan));
  t.ok(
    /after the owner approved one EUR document with a passkey/.test(no.message),
    no.message
  );
  await c.knex('ApproverPasskey').update({ addProof: '{}' });
  const said = await refusal(() => c.decide(fresh.approval.id));
  t.ok(
    /until the owner has looked at the passkeys' page/.test(said.message),
    said.message
  );
});

/* ------------------------------------------------------------------ */
/* Once per company file                                              */
/* ------------------------------------------------------------------ */

const NEEDS = Version.gt(RATES_NEED, RUNNING) ? RUNNING : RATES_NEED;
const needed = (c: Company) =>
  c
    .knex('SingleValue')
    .where({ parent: 'SystemSettings', fieldname: 'minAppVersion' });

withCompany('378: once per company file', async (t, c) => {
  t.equal(await rulesInForce(c.fyo), null);
  t.equal(await ratesCountedSince(c.fyo), null, 'nothing without rules');
  t.notOk((await needed(c))[0]?.value, 'and any version may open it');
  await c.rules(rule(['owner'], '1000'));
  const since = await ratesCountedSince(c.fyo);
  t.ok(since, 'marked with the first rules');
  t.equal((await needed(c))[0]?.value, NEEDS, 'an older one may not open it');
  await c.rules(rule(['owner'], '2000'));
  t.equal(await ratesCountedSince(c.fyo), since, 'once');

  await c.knex('AuditRecord').where(MARK).delete();
  await needed(c).update({ value: '0.4.40' });
  await c.knex.raw(
    "CREATE TEMP TRIGGER no_mark BEFORE INSERT ON AuditRecord WHEN NEW.source = 'pacioli:issue-378' BEGIN SELECT RAISE(ABORT, 'refused for the test'); END"
  );
  try {
    const e = await refusal(() => rulesInForce(c.fyo));
    t.deepEqual(
      [e.code, e.details?.reason],
      ['APPROVAL_RULES_UNVERIFIED', 'NOT_COUNTED'],
      'nothing is judged with rules that count less than they will'
    );
    t.notEqual((await needed(c))[0]?.value, NEEDS, 'nor is it half done');
  } finally {
    await c.knex.raw('DROP TRIGGER no_mark');
  }
  t.ok(await rulesInForce(c.fyo), 'the next reading does it');
  t.equal((await needed(c))[0]?.value, NEEDS);
});

test('378: the version the rates need is the one that brings them', (t) => {
  const changelog = readFileSync(
    path.join(__dirname, '../../CHANGELOG.md'),
    'utf8'
  );
  const releases = changelog
    .split(/^## v/m)
    .slice(1)
    .map((text) => ({ version: text.split(' ')[0], text }));
  // Part C (speed) named the issue before, so by the entry's own words.
  const brings = releases.filter((r) =>
    /compare amounts in another currency with the books' rate/i.test(r.text)
  );
  const first = brings[brings.length - 1]?.version;
  if (first) t.equal(first, RATES_NEED, 'the first release with them');
  else
    t.notOk(
      releases.find((r) => !Version.gt(RATES_NEED, r.version)),
      `${RATES_NEED} isn't out without them`
    );
  t.end();
});
