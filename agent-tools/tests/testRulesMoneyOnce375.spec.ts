/**
 * Issue 375: once per company file, the rules on payments begin to count
 * money: an older Pacioli may not open the file again, requests for entries
 * are counted again so that they add up by their parties, and the moment is
 * kept. All in one transaction; until it is done the rules refuse.
 *
 * All names and figures are made up (shared rule 9).
 */
import BetterSQLite3 from 'better-sqlite3';
import fs from 'fs';
import os from 'os';
import path from 'path';
import test from 'tape';
import { RUNNING } from 'backend/database/neededVersion';
import { openCompanyFyo } from 'server/core';
import { saveApprovalRules } from '../approvalRules';
import { Version } from 'utils/version';
import { rulesInForce } from '../ruleJudgement';
import { RATES_NEED } from '../needVersion';
import { MONEY_NEED, moneyCountedSince } from '../ruleMoneyOnce';
import { OWNER, refusal, rule, TOKEN, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const PAID = { schemaName: 'Payment', action: 'submit', paymentType: 'pay' };
const MARK = { source: 'pacioli:issue-375', kind: 'SettingChanged' };

/**
 * What this version raises a file to (RUNNING while numbered below): issue
 * 378's, the later one (ruleRatesOnce.ts).
 */
const NEEDS = Version.gt(RATES_NEED, RUNNING) ? RUNNING : RATES_NEED;
const setNeeded = (c: Any, value: string) =>
  c
    .knex('SingleValue')
    .where({ parent: 'SystemSettings', fieldname: 'minAppVersion' })
    .update({ value });

const needed = async (c: Any) =>
  (
    await c
      .knex('SingleValue')
      .where({ parent: 'SystemSettings', fieldname: 'minAppVersion' })
  )[0]?.value as string | undefined;

withCompany('375: without rules, nothing is done', async (t, c) => {
  t.equal(await moneyCountedSince(c.fyo), null);
  t.equal(await rulesInForce(c.fyo), null);
  t.equal((await c.knex('AuditRecord').where(MARK)).length, 0);
});

withCompany('375: done once, with the first rules', async (t, c) => {
  await c.rules(rule(['owner'], '1000', PAID));
  const since = await moneyCountedSince(c.fyo);
  t.ok(since, 'the moment is kept');
  t.ok(Version.gt(RATES_NEED, MONEY_NEED), 'issue 378 needs a later one');
  t.equal(await needed(c), NEEDS, 'an older Pacioli may not open it');
  await c.rules(rule(['owner'], '2000', PAID));
  t.equal(
    (await c.knex('AuditRecord').where(MARK)).length,
    1,
    'a later version of the rules does nothing again'
  );
  t.equal(await moneyCountedSince(c.fyo), since);
});

withCompany('375: a file from before is counted again', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID));
  const entry = await c.draftEntry([
    [payable, 600, 0, 'Seller'],
    [cash, 0, 600],
  ]);
  const id = await c.ask(entry, 'JournalEntry');
  // As v0.4.55 kept it: by the cash account only, and no mark.
  await c
    .knex('AgentApproval')
    .where({ name: id })
    .update({ countedFor: JSON.stringify([`account:${cash}`]) });
  await c.knex('AuditRecord').where(MARK).delete();
  await c
    .knex('SingleValue')
    .where({ parent: 'SystemSettings', fieldname: 'minAppVersion' })
    .update({ value: '0.4.55' });

  t.ok(await rulesInForce(c.fyo), 'the rules are read');
  const [row] = await c.knex('AgentApproval').where({ name: id });
  t.deepEqual(
    JSON.parse(row.countedFor),
    ['party:Seller', `account:${cash}`],
    'the waiting entry adds up by its party now'
  );
  t.ok(await moneyCountedSince(c.fyo), 'and the moment is kept');
});

withCompany('375: if it fails, the rules refuse', async (t, c) => {
  await c.rules(rule(['owner'], '1000', PAID));
  await c.knex('AuditRecord').where(MARK).delete();
  await setNeeded(c, '0.4.40');
  await c.knex.raw(
    "CREATE TEMP TRIGGER no_mark BEFORE INSERT ON AuditRecord WHEN NEW.source = 'pacioli:issue-375' BEGIN SELECT RAISE(ABORT, 'refused for the test'); END"
  );
  try {
    const e = await refusal(() => rulesInForce(c.fyo));
    t.deepEqual(
      [e.code, e.details?.reason],
      ['APPROVAL_RULES_UNVERIFIED', 'NOT_COUNTED'],
      'nothing is judged with rules that count less than they will'
    );
    t.equal(await needed(c), '0.4.40', 'and the file is not raised either');
  } finally {
    await c.knex.raw('DROP TRIGGER no_mark');
  }
  t.ok(await rulesInForce(c.fyo), 'the next reading does it');
});

withCompany('375: a note from before is known as one', async (t, c) => {
  await c.rules(rule(['owner'], '1000', PAID));
  const sale = await c.sale(900);
  await c.decide(await c.ask(sale));
  await c.post(sale);
  const note = (
    await c.tool('create_draft_credit_note', {
      invoiceType: 'SalesInvoice',
      invoice: sale,
      date: '2026-03-02',
      returnReason: 'made up',
    })
  ).name as string;
  const id = await c.ask(note);
  const other = await c.ask(await c.sale(800));
  await c
    .knex('AgentApproval')
    .whereIn('name', [id, other])
    .update({ countedAs: '' });
  await c.knex('AuditRecord').where(MARK).delete();
  t.ok(await rulesInForce(c.fyo), 'the rules are read');
  const as = async (name: string) =>
    (await c.knex('AgentApproval').where({ name }))[0].countedAs;
  t.equal(await as(id), 'return', 'the note is counted as a note now');
  t.equal(await as(other), '', 'an invoice is not read again');
});

withCompany('375: a file from an older version is raised', async (t, c) => {
  await c.rules(rule(['owner'], '1000', PAID));
  await c.knex('AuditRecord').where(MARK).delete();
  await setNeeded(c, '0.4.40');
  t.ok(await rulesInForce(c.fyo), 'the rules are read');
  t.equal(await needed(c), NEEDS, 'raised, so no older Pacioli opens it');
});

withCompany('375: a file that needs a later version keeps it', async (t, c) => {
  await c.rules(rule(['owner'], '1000', PAID));
  await c.knex('AuditRecord').where(MARK).delete();
  await setNeeded(c, '0.4.10');
  t.ok(await rulesInForce(c.fyo));
  t.equal(await needed(c), NEEDS, 'raised from below');
  await c.knex('AuditRecord').where(MARK).delete();
  const later = Version.gt('0.4.99', NEEDS) ? '0.4.99' : '9.0.0';
  await setNeeded(c, later);
  t.ok(await rulesInForce(c.fyo));
  t.equal(await needed(c), later, 'never lowered');
});

test('375: done when the file is opened', async (t) => {
  process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'money-375-'));
  const file = path.join(dir, 'before.db');
  const made = (await openCompanyFyo(file, {
    companyName: 'Mẫu Cũ (synthetic)',
    bankName: 'Ngân hàng Mẫu',
    country: 'Vietnam',
    fiscalYearStart: '2026-01-01',
    fiscalYearEnd: '2026-12-31',
  } as Any)) as Any;
  await saveApprovalRules(made, {
    rules: [rule(['owner'], '1000', PAID)],
    ...OWNER,
    credential: 'owner',
    reason: 'synthetic',
  } as Any);
  await made.close();
  // As v0.4.55 left it: no mark, and the file opens in older versions.
  const raw = new BetterSQLite3(file);
  raw
    .prepare('DELETE FROM AuditRecord WHERE source = ? AND kind = ?')
    .run(MARK.source, MARK.kind);
  raw
    .prepare(
      "UPDATE SingleValue SET value = '0.4.40' WHERE parent = 'SystemSettings' AND fieldname = 'minAppVersion'"
    )
    .run();
  raw.close();
  const fyo = (await openCompanyFyo(file)) as Any;
  try {
    t.ok(await moneyCountedSince(fyo), 'the moment is kept at the open');
    t.equal(
      (
        await fyo.db.getSingleValues({
          fieldname: 'minAppVersion',
          parent: 'SystemSettings',
        })
      )[0]?.value,
      NEEDS,
      'and the file raised'
    );
  } finally {
    await fyo.close();
  }
  t.end();
});

withCompany('375: a posted request is counted again too', async (t, c) => {
  const cash = await c.leaf({ accountType: 'Cash' });
  const payable = await c.leaf({ accountType: 'Payable' });
  await c.rules(rule(['owner'], '1000', PAID));
  const entry = await c.draftEntry([
    [payable, 600, 0, 'Seller'],
    [cash, 0, 600],
  ]);
  const id = await c.ask(entry, 'JournalEntry');
  await c.decide(id);
  await c.post(entry, 'JournalEntry');
  await c
    .knex('AgentApproval')
    .where({ name: id })
    .update({ countedFor: JSON.stringify([`account:${cash}`]) });
  await c.knex('AuditRecord').where(MARK).delete();
  t.ok(await rulesInForce(c.fyo));
  const [row] = await c.knex('AgentApproval').where({ name: id });
  t.deepEqual(
    JSON.parse(row.countedFor),
    ['party:Seller', `account:${cash}`],
    'posted within the window: it adds up by its party now'
  );
});
