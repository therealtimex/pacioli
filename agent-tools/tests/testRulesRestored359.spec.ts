/**
 * Issue 359, part 4: an older company file put back, and a file that comes to
 * another computer. Beside the file Pacioli keeps the version of the rules it
 * last ran with (agent-tools/keptRules.ts). When the file's own differ from
 * it, nothing is approved or posted until the owner chooses.
 *
 * All names and figures are made up (shared rule 9).
 */
import { MIN_APP_VERSION, RUNNING } from 'backend/database/neededVersion';
import { readFileSync } from 'fs';
import { withDbTransaction } from 'models/dbTransaction';
import path from 'path';
import test from 'tape';
import { Version } from 'utils/version';
import {
  confirmRules,
  makeCredential,
  revokeCredential,
} from '../../server/credentials';
import {
  APPROVAL_RULE_SET,
  approvalRules,
  approvedWithoutRules,
  confirmRulesHere,
  idsNamed,
  RULES_NEED,
  rulesToConfirm,
} from '../approvalRules';
import { describeBatch, getBatch } from '../batches';
import { RATES_NEED } from '../needVersion';
import { invokeAgentTool } from '../invoke';
import { setRulesMemory } from '../keptRules';
import type { Company } from './rulesCompany359';
import {
  OWNER,
  refusal,
  rule,
  TOKEN,
  told,
  withCompany,
} from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** What the agent reads of the rules. */
const brief = async (c: Company) =>
  ((await invokeAgentTool(c.fyo, 'get_company_context', {})).result as Any)
    .approvalRules as Any;

/** The copy, as the server would keep it on the disk. */
const disk = { text: null as string | null, full: false };
const withCopy = (
  name: string,
  run: (t: Any, c: Company & ReturnType<typeof helpers>) => Promise<void>
) =>
  withCompany(name, async (t, c) => {
    disk.text = null;
    disk.full = false;
    setRulesMemory({
      read: () => disk.text,
      write(_, text) {
        if (disk.full) throw new Error('ENOSPC');
        disk.text = text;
      },
    });
    try {
      await run(t, { ...c, ...helpers(c) });
    } finally {
      setRulesMemory(null);
      process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    }
  });

const TABLES = [
  APPROVAL_RULE_SET,
  'ApproverAction',
  'AgentApproval',
  'AgentApprovalBatch',
];
function helpers(c: Company) {
  /** The file as it is now; call the answer to put it back. */
  const backup = async () => {
    const rows = await Promise.all(TABLES.map((t) => c.knex(t).select()));
    return async () => {
      for (const [i, table] of TABLES.entries()) {
        await c.knex(table).del();
        for (const row of rows[i]) await c.knex(table).insert(row);
      }
    };
  };
  const amounts = (list: { above: string | null }[]) =>
    list.map((r) => r.above).join(' ') || 'none';
  /** `in force 2: 500`, or why not, with what is offered. */
  const now = async () => {
    const s = await approvalRules(c.fyo);
    if (s.state === 'none') return 'none';
    if (s.state === 'inForce') {
      const here = s.confirmedHere ? '' : ', not confirmed here';
      return `in force ${s.version}: ${amounts(s.rules)}${here}`;
    }
    const shown = (await rulesToConfirm(c.fyo))!;
    return `${shown.why}; ${shown.offered
      .map(
        (o) =>
          `${o.from} ${o.version}: ${amounts(o.rules)}${
            o.checked ? '' : ' unchecked'
          }`
      )
      .join(', ')}`;
  };
  const kept = () => (disk.text ? JSON.parse(disk.text).version : null);
  const by = { ...OWNER, credential: 'owner', reason: 'this one' };
  const choose = async (from: 'file' | 'copy') => {
    const s = (await rulesToConfirm(c.fyo))!;
    const { version, hash } = s.offered.find((o) => o.from === from)!;
    return confirmRules(c.fyo, {
      choice: { version, hash },
      seen: s.seen,
      ...by,
    });
  };
  const above = (amount: string | null, ...who: string[]) =>
    c.rules(rule(who.length ? who : ['owner'], amount));
  return { backup, now, kept, by, choose, above };
}

withCopy('359: an older file is put back', async (t, c) => {
  await c.above('100');
  const older = await c.backup();
  t.equal(c.kept(), 1);
  await c.above('200', c.lan);
  t.equal(c.kept(), 2, 'each save is kept');
  t.equal(await c.now(), 'in force 2: 200');

  const name = await c.sale(50);
  const id = await c.ask(name);
  await c.decide(id);
  const newer = await c.backup();
  const other = await c.sale(60);

  await older();
  t.equal(await c.now(), 'older; file 1: 100, copy 2: 200');
  const s = (await rulesToConfirm(c.fyo))!;
  t.equal(s.lastRan?.version, 2);
  t.equal(s.lastRan?.setBy, 'human-1');
  const waiting = await c.ask(other);
  const e = await refusal(() => c.decide(waiting));
  t.equal(e.code, 'APPROVAL_RULES_UNVERIFIED', 'nothing is approved');
  t.equal(
    e.message,
    "Pacioli last ran this company with version 2 of the approval rules, which the company file doesn't have. An older company file may have been put back. Nothing is approved or posted until the owner confirms which rules apply. Tell the owner."
  );
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_RULES_UNVERIFIED older',
    'nor posted'
  );
  t.equal(
    await told(() => c.above('300')),
    'APPROVAL_RULES_UNVERIFIED older',
    'an ordinary save is no way round'
  );
  t.equal(c.kept(), 2, 'and looking at it changes no copy');

  await c.choose('copy');
  t.equal(await c.now(), 'in force 2: 200', 'the later rules, one above');
  const [row] = await c
    .knex(APPROVAL_RULE_SET)
    .orderBy('version', 'desc')
    .limit(1);
  const [first] = s.offered;
  t.equal(row.prevHash, first.hash, 'built on the file’s');
  t.deepEqual(JSON.parse(row.took), {
    from: 'copy',
    version: 2,
    hash: s.lastRan!.hash,
  });
  t.deepEqual(
    JSON.parse(row.setAside),
    [{ version: 2, hash: s.lastRan!.hash }],
    'and names what it replaced'
  );
  await c.decide(waiting);
  await c.post(other);
  t.ok(await c.posted(other), 'the business goes on');

  await older();
  t.equal(await c.now(), 'older; file 1: 100, copy 2: 200', 'every time');
  await c.choose('file');
  t.equal(await c.now(), 'in force 2: 100', 'the owner may take the older');

  // The file from before that comes back: neither knows the other's version.
  await newer();
  t.equal(await c.now(), 'older; file 2: 200, copy 2: 100');
  t.match(
    (await refusal(() => c.above('300'))).message,
    /version 2 of the approval rules, and the company file's has other content/
  );
});

withCopy('359: a file from before there were rules', async (t, c) => {
  const without = await c.backup();
  await c.above('100');
  await c.above('200');
  await without();
  t.equal(await c.now(), 'older; copy 2: 200', 'not a company without rules');
  t.equal(await told(() => c.above('300')), 'APPROVAL_RULES_UNVERIFIED older');
  await c.choose('copy');
  t.equal(await c.now(), 'in force 1: 200', 'it starts again at 1');

  await without();
  const s = (await rulesToConfirm(c.fyo))!;
  await confirmRules(c.fyo, {
    choice: { rules: [] },
    seen: s.seen,
    ...c.by,
  });
  t.equal(await c.now(), 'in force 1: none', 'or typed in: none any more');
  await without();
  t.equal(await c.now(), 'older; copy 1: none', 'that is a version too');
});

withCopy('359: on another computer', async (t, c) => {
  await c.above('100');
  disk.text = null;
  t.equal(await c.now(), 'in force 1: 100, not confirmed here');
  t.equal((await brief(c)).confirmedHere, false, 'the agent sees that');
  const name = await c.sale(50);
  await c.decide(await c.ask(name));
  await c.post(name);
  t.ok(await c.posted(name), 'the business goes on meanwhile');
  t.equal(disk.text, null, 'and nothing is kept without the owner');

  const s = (await approvalRules(c.fyo)) as Any;
  const shown = { version: s.version, hash: s.hash };
  const here = (more: Any = {}) =>
    confirmRulesHere(c.fyo, { ...c.by, shown, ...more });
  t.equal(
    await told(() => here({ credential: c.lan })),
    'FORBIDDEN',
    'not a named approver'
  );
  t.equal(
    await told(() => here({ approverKind: 'delegate' })),
    'FORBIDDEN',
    'nor a Delegate'
  );
  t.equal(
    await told(() => here({ shown: { ...shown, version: 2 } })),
    'CONFLICT RULES_CHANGED',
    'only what was shown'
  );
  const { actionId } = await here();
  t.equal(await c.now(), 'in force 1: 100');
  t.notOk('confirmedHere' in (await brief(c)), 'and nothing more of it');
  const [act] = await c.knex('ApproverAction').where({ name: actionId });
  t.equal(act.action, 'accept_restored_rules');
  t.equal(act.rulesVersion, 1, 'recorded, with the version');
  t.equal(JSON.parse(act.detail).why, 'new_computer');
  t.equal(await told(() => here()), 'CONFLICT', 'once');

  disk.text = null;
  await c.above('200');
  t.equal(await c.now(), 'in force 2: 200', 'a save of the owner’s is one too');
});

withCopy('359: a copy that can’t be written', async (t, c) => {
  await c.above('100');
  const older = await c.backup();
  disk.full = true;
  await c.above('200');
  t.equal(c.kept(), 1);
  t.equal(await c.now(), 'in force 2: 200', 'the file has what the copy has');
  t.equal(c.kept(), 1);
  disk.full = false;
  await withDbTransaction(c.fyo, () => c.now());
  t.equal(c.kept(), 1, 'not in the middle of a write');
  await c.now();
  t.equal(c.kept(), 2, 'kept as soon as it can be');

  await older();
  disk.full = true;
  t.equal(
    await told(() => c.choose('file')),
    'EXECUTION_ERROR RULES_COPY_NOT_WRITTEN'
  );
  t.equal(
    await c.now(),
    'older; file 2: 100, copy 2: 200',
    'the confirmation is offered again'
  );
  disk.full = false;
  await c.choose('file');
  t.equal(await c.now(), 'in force 3: 100');

  // Undone with the transaction around it.
  await withDbTransaction(c.fyo, async () => {
    await c.above('900');
    throw new Error('undone');
  }).catch(() => undefined);
  t.equal(await c.now(), 'in force 3: 100');
  t.equal(c.kept(), 3);
});

withCopy('359: a copy that can’t be read', async (t, c) => {
  await c.above('100');
  const good = disk.text!;
  const as = (change: Any) =>
    JSON.stringify({ ...JSON.parse(good), ...change });
  for (const bad of [
    '',
    'x',
    '[]',
    'null',
    '{}',
    as({ version: '1' }),
    as({ version: 1.5 }),
    as({ rules: {} }),
    as({ signature: undefined }),
  ]) {
    disk.text = bad;
    t.equal(await c.now(), 'copy_unreadable; file 1: 100', bad.slice(0, 20));
  }
  t.match(
    (await refusal(() => c.above('200'))).message,
    /^Pacioli can't read which approval rules it last ran this company with/
  );
  await c.choose('file');
  t.equal(await c.now(), 'in force 2: 100', 'once confirmed, it is replaced');
  disk.text = 'x';
  await c.knex(APPROVAL_RULE_SET).del();
  await c.knex('ApproverAction').del();
  t.notEqual(await c.now(), 'none', 'nor is there no rule');
});

withCopy('359: a copy that nobody can vouch for', async (t, c) => {
  await c.above('100', c.lan);
  const like = JSON.parse(disk.text!);
  // Somebody writes a looser one beside the file, with their own digest.
  const people = JSON.parse(like.people);
  people[0].digest = 'a'.repeat(64);
  const looser = like.rules.replace('"100"', '"999999"');
  disk.text = JSON.stringify({
    ...like,
    version: 2,
    rules: looser,
    people: JSON.stringify(people),
  });
  t.equal(await c.now(), 'older; file 1: 100, copy 2: 999999 unchecked');
  const s = (await rulesToConfirm(c.fyo))!;
  const copy = s.offered.find((o) => o.from === 'copy')!;
  t.equal(copy.people[0].signIn, 'same', 'shown as the file’s version has her');
  await c.choose('copy');
  const after = (await approvalRules(c.fyo)) as Any;
  t.equal(after.people[0].digest, JSON.parse(like.people)[0].digest);
  t.equal(await c.now(), 'in force 2: 999999', 'only its rules, if chosen');

  // With another key nothing vouches for either.
  process.env.PACIOLI_APPROVER_TOKEN = `${TOKEN}-another`;
  t.equal(
    await c.now(),
    'cannot_check; file 2: 999999 unchecked, file 1: 100 unchecked'
  );
  await c.knex(APPROVAL_RULE_SET).where({ version: 2 }).del();
  t.equal(
    await c.now(),
    'cannot_check; file 1: 100 unchecked, copy 2: 999999 unchecked'
  );
  await c.choose('copy');
  const again = (await approvalRules(c.fyo)) as Any;
  t.equal(again.version, 1);
  t.ok(again.people[0].revokedAt, 'and her sign-in ends');
});

withCopy('359: what the company file has and isn’t offered', async (t, c) => {
  const file = async () => (await rulesToConfirm(c.fyo))!.file;
  await c.above('100', c.lan);
  const putBack = await c.backup();
  await c.above('200', c.lan);
  const later = disk.text!;
  await putBack();
  t.equal(await c.now(), 'older; file 1: 100, copy 2: 200');
  t.equal(await file(), null, 'an older file: both are offered');

  // A version by hand, on top of the signed one.
  const [row] = await c.knex(APPROVAL_RULE_SET).select();
  await c.knex(APPROVAL_RULE_SET).insert({
    ...row,
    name: 'by-hand',
    version: 7,
  });
  t.notOk(/7/.test(await c.now()), 'not offered');
  t.equal(await file(), 'unsigned', 'and said');

  await c.knex(APPROVAL_RULE_SET).del();
  disk.text = later;
  t.equal(await c.now(), 'older; copy 2: 200');
  t.equal(await file(), 'none', 'no rules in it at all');
});

withCopy('359: people whom only the later rules knew', async (t, c) => {
  await c.above('100');
  const older = await c.backup();
  await c.above('200', c.lan);
  await revokeCredential(c.fyo, c.lan, c.who);
  t.equal(await c.now(), 'in force 3: 200');
  t.equal(c.kept(), 3, 'a revoke is kept too');
  await older();
  await c
    .knex('ApproverCredential')
    .where({ name: c.lan })
    .update({ revokedAt: null });
  t.ok((await idsNamed(c.fyo)).includes(c.lan), 'her number isn’t given again');
  await c.choose('file');
  const s = (await approvalRules(c.fyo)) as Any;
  t.equal(s.people.length, 1);
  t.ok(s.people[0].revokedAt, 'she stays revoked under the older rules');
  t.equal(
    await told(() => c.above('300', c.lan)),
    'VALIDATION_ERROR SIGN_IN_REVOKED'
  );
});

withCopy('359: approved by a Pacioli without the rules', async (t, c) => {
  const early = await c.ask(await c.sale(10));
  await c.decide(early);
  await c.above('100');
  const known = await c.ask(await c.sale(10));
  await c.decide(known);
  t.deepEqual(await approvedWithoutRules(c.fyo), { decisions: [], more: 0 });
  // As one from before issue 359 leaves them.
  const name = await c.sale(5000);
  const id = await c.ask(name);
  const at = new Date(Date.now() + 1000).toISOString();
  const decided = {
    status: 'approved',
    approverId: 'human-1',
    approverKind: 'human',
    decidedAt: at,
    rulesVersion: null,
    rulesHash: null,
  };
  await c.knex('AgentApproval').where({ name: id }).update(decided);
  const batch = (await c.askAll(await c.sale(20))).id as string;
  await c
    .knex('AgentApprovalBatch')
    .where({ name: batch })
    .update({ ...decided, rulesVersion: 0 });
  const { decisions, more } = await approvedWithoutRules(c.fyo);
  t.equal(more, 0);
  t.deepEqual(
    decisions.sort((a, b) => (a.kind < b.kind ? -1 : 1)),
    [
      {
        ...{ kind: 'approval', id, schemaName: 'SalesInvoice', name },
        ...{ approverId: 'human-1', decidedAt: at, checked: false },
      },
      {
        ...{ kind: 'batch', id: batch, schemaName: null, name: null },
        ...{ approverId: 'human-1', decidedAt: at, checked: false },
      },
    ],
    'written by hand: nothing signs it'
  );
  t.equal((await brief(c)).approvedWithoutRules, 2, 'the agent sees how many');
  // An older Pacioli drops the columns: what was judged isn't listed for it.
  // Nor is what was judged by an earlier version of the rules.
  await c.above('200');
  for (const table of ['AgentApproval', 'AgentApprovalBatch'])
    await c.knex(table).update({ rulesVersion: null, rulesHash: null });
  t.deepEqual(
    (await approvedWithoutRules(c.fyo)).decisions.map((d) => d.id).sort(),
    [id, batch].sort()
  );
});

withCopy('359: an older Pacioli has dropped the columns', async (t, c) => {
  await c.rules({ ...rule([c.lan], '500'), together: 7 });
  const left = await c.sale(5000);
  const asked = await c.ask(left);
  await c.decide(asked, c.lan);
  const small = await c.sale(300);
  await c.ask(small);
  const done = await c.sale(6000);
  const used = await c.ask(done);
  await c.decide(used, c.lan);
  await c.post(done);
  const changed = await c.ask(await c.sale(7000));
  await c.decide(changed, c.lan);
  const inBatch = await c.sale(8000);
  const batch = (await c.askAll(inBatch)).id as string;
  await c.decideAll(batch, c.lan);
  const gone = {
    AgentApproval: ['rulesVersion', 'rulesHash'],
    AgentApprovalBatch: ['rulesVersion', 'rulesHash'],
    ApproverAction: ['rulesVersion', 'rulesHash', 'keyId', 'signature'],
  };
  const counted = ['For', 'Amount', 'Date', 'As'].map((x) => `counted${x}`);
  for (const [table, columns] of Object.entries(gone)) {
    const all = table === 'AgentApproval' ? [...columns, ...counted] : columns;
    await c
      .knex(table)
      .update(Object.fromEntries(all.map((x) => [x, null as string | null])));
  }
  t.equal(await c.now(), 'in force 1: 500', 'the rules are as they were');
  t.equal(
    (await brief(c)).approvedWithoutRules,
    undefined,
    'approved under them, whatever was dropped'
  );
  await c
    .knex('AgentApproval')
    .where({ name: changed })
    .update({ decisionReason: 'something else' });
  const shown = (v: Any) => [
    v.effectiveStatus,
    v.decision.signatureCheck,
    v.decision.signatureValid,
  ];
  t.deepEqual(
    shown(await c.view(used)),
    ['posted', 'rulesDropped', null],
    'posted: not called changed'
  );
  t.deepEqual(shown(await c.view(asked)), [
    'unverifiable',
    'rulesDropped',
    null,
  ]);
  t.deepEqual(
    shown(await c.view(changed)),
    ['invalid', 'invalid', false],
    'one that was changed still is'
  );
  const record = (await getBatch(c.fyo, batch))!;
  t.deepEqual(shown(await describeBatch(c.fyo, record)), [
    'unverifiable',
    'rulesDropped',
    null,
  ]);
  for (const v of [
    await c.view(asked),
    await describeBatch(c.fyo, record, { checkCurrent: true }),
  ] as Any[]) {
    t.ok(v.rulesApply?.length, `${String(v.id)}: a rule applies`);
    t.notOk(v.rulesNotMet, 'and “without the rules” isn’t said');
  }
  for (const name of [left, inBatch]) {
    const e = await refusal(() => c.post(name));
    t.equal(e.code, 'APPROVAL_INVALID');
    t.match(e.message, /a Pacioli from before the approval rules drops it/);
    t.match(e.message, /It needs approving again/);
    t.notOk(await c.posted(name));
  }
  // It has dropped the sign-ins' signatures too (issue 365).
  await c.knex('ApproverCredential').update({ keyId: null, signature: null });
  t.deepEqual((await brief(c)).signInsChanged, [
    { id: c.lan, name: 'Lan', rules: ['R1'] },
  ]);
  t.equal((await c.view(asked)).lapsed.code, 'APPROVER_SIGN_IN_UNVERIFIED');
  t.equal(
    await told(() => c.post(left)),
    'APPROVAL_REQUIRED',
    'approved before, not posted: it posts nothing'
  );
  t.notOk(await c.posted(left));
  t.equal(
    await told(() => c.ask(left)),
    'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE',
    'whom the rules name can’t be told: nobody approves, not everybody'
  );
  // 300 before and 300 now: above 500 together, though what the earlier
  // request counted is gone.
  const third = await c.sale(300);
  t.equal(
    await told(() => c.ask(third)),
    'BUSINESS_RULE_VIOLATION NOBODY_CAN_APPROVE',
    'added up all the same'
  );
  t.equal(
    await told(() => c.above('500', c.lan)),
    'VALIDATION_ERROR SIGN_IN_CHANGED',
    'the old sign-in isn’t named again'
  );
  const { credential } = await makeCredential(
    c.fyo,
    { kind: 'approver', fullName: 'Lan again' },
    c.who
  );
  await c.above('500', credential.id);
  const again = await c.ask(left);
  t.notEqual(again, asked);
  t.equal(await told(() => c.decide(again)), 'RULE_NOT_MET');
  await c.decide(again, credential.id);
  await c.post(left);
  t.ok(await c.posted(left), 'with a new sign-in, named by the owner');
});

test('359: the version that the rules need is the one that brought them', (t) => {
  const changelog = readFileSync(
    path.join(__dirname, '../../CHANGELOG.md'),
    'utf8'
  );
  const released = changelog
    .split(/^## v/m)
    .slice(1)
    .find((s) => s.startsWith(`${RULES_NEED} `));
  t.ok(
    !released || /#359\b/.test(released),
    `v${RULES_NEED} is released without the approval rules (issue 359): set RULES_NEED to the release that ships them`
  );
  t.end();
});

withCopy('359: the oldest Pacioli that may open the file', async (t, c) => {
  const needs = async () =>
    (
      await c
        .knex('SingleValue')
        .where({ parent: 'SystemSettings', fieldname: MIN_APP_VERSION })
    )[0]?.value ?? null;
  t.equal(await needs(), null, 'any, without rules');
  await c.above('100');
  // Issue 378: rules that count at the books' rate raise it to RATES_NEED
  // (ruleRatesOnce.ts). Each is this very version while it isn't numbered yet.
  const capped = (v: string) => (Version.gt(v, RUNNING) ? RUNNING : v);
  const [a, b] = [capped(RULES_NEED), capped(RATES_NEED)];
  const expected = Version.gt(a, b) ? a : b;
  t.equal(await needs(), expected);
  await c.rules();
  t.equal(await needs(), expected, 'also when the rules are taken away');
  const settings = c.fyo.singles.SystemSettings!;
  await settings.setAndSync('hideGetStarted', true);
  t.equal(await needs(), expected, 'saving the settings keeps it');
  await settings.set(MIN_APP_VERSION, '0.0.1');
  t.match(
    String(await refusal(() => settings.sync())),
    /Only Pacioli itself changes which version/
  );
  await settings.load();
  await c
    .knex('SingleValue')
    .where({ parent: 'SystemSettings', fieldname: MIN_APP_VERSION })
    .update({ value: '9.0.0' });
  await c.above('200');
  t.equal(await needs(), '9.0.0', 'never lowered');
});
