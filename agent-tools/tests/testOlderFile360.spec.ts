/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 360: an older company file, from before the first passkey, beside
 * newer copies. Without rules nothing is approved or posted until the owner
 * goes on with it as it is, and that opens nothing else. All names are made up.
 */
import {
  approvalRules,
  goOnWithOlderFile,
  passkeyMode,
  rulesToConfirm,
  saveApprovalRules,
} from '../approvalRules';
import { setRulesMemory } from '../keptRules';
import { setPasskeysMemory } from '../passkeyMemory';
import { approverActionVerifies } from '../selfApproval';
import { AGENT_TOOLS } from '../registry';
import { Person } from './passkeyPerson360';
import { ACT, signer } from './passkeyRules360';
import {
  Company,
  refusal,
  rule,
  told,
  TOKEN,
  withCompany,
} from './rulesCompany359';

const TABLES = ['ApproverPasskey', 'ApprovalRuleSet', 'ApproverAction'];
const KEPT = ['passkeyChainId', 'recoveryPublicKey'];

/** The company file, and the two copies beside it. */
async function folder(c: Company) {
  const beside = { rules: null as string | null, keys: null as string | null };
  setRulesMemory({
    read: () => beside.rules,
    write: (_, v) => void (beside.rules = v),
  });
  setPasskeysMemory({
    read: () => beside.keys,
    write: (_, v) => void (beside.keys = v),
  });
  const backup = async () => {
    const rows = await Promise.all(TABLES.map((x) => c.knex(x)));
    const kept = await c.knex('SingleValue').whereIn('fieldname', KEPT);
    return async () => {
      for (const [i, table] of TABLES.entries()) {
        await c.knex(table).delete();
        for (const r of rows[i]) await c.knex(table).insert(r);
      }
      await c.knex('SingleValue').whereIn('fieldname', KEPT).delete();
      for (const r of kept) await c.knex('SingleValue').insert(r);
    };
  };
  const owner = () =>
    new Person(c.fyo, { approverCredential: 'owner', approverId: 'human-1' });
  const now = async () => {
    const s = await approvalRules(c.fyo);
    return s.state === 'unverified' ? s.why : s.state;
  };
  const way = async () => (await rulesToConfirm(c.fyo))?.way;
  const goOn = async (over: object = {}) =>
    goOnWithOlderFile(c.fyo, {
      ...ACT,
      seen: (await rulesToConfirm(c.fyo))?.seen ?? '',
      ...over,
    });
  return { beside, backup, owner, now, way, goOn };
}
const cleared = (run: (t: any, c: Company) => Promise<void>) =>
  async function (t: any, c: Company) {
    try {
      await run(t, c);
    } finally {
      setRulesMemory(null);
      setPasskeysMemory(null);
    }
  };
const RULE = [rule(['owner'], '100')];

withCompany(
  '360: an older file without rules, gone on with',
  cleared(async (t, c) => {
    const { beside, backup, owner, now, way, goOn } = await folder(c);
    const sale = await c.sale(200);
    const id = await c.ask(sale);
    const older = await backup();
    const { device, passkey } = (await owner().first()) as any;
    await signer(c, device).save(RULE);
    await older();
    beside.rules = null;

    t.equal(await now(), 'before_passkeys');
    const s = (await rulesToConfirm(c.fyo))!;
    t.deepEqual([s.way, s.file, s.offered], ['goOn', 'none', []]);
    const since = Date.parse(s.passkeysSince!);
    t.ok(Date.now() - since < 60_000 && since <= Date.now(), 'since when');
    t.notOk(passkey && beside.keys === null, 'the copy is as it was');

    // Nobody approves or posts before the owner's answer.
    const STOPPED = 'APPROVAL_RULES_UNVERIFIED before_passkeys';
    t.equal(await told(() => c.decide(id)), STOPPED, 'the owner');
    t.equal(await told(() => c.decide(id, c.lan)), STOPPED, 'Lan');
    t.equal(await told(() => c.post(sale)), STOPPED, 'the agent');
    t.equal(await told(() => c.rules(...RULE)), STOPPED, 'no rule either');
    t.equal(
      await told(() => c.confirm({ rules: [] })),
      STOPPED,
      'nor by the ordinary confirmation'
    );
    t.match(
      (await refusal(() => c.post(sale))).message,
      /probably an older one\. Nothing is approved or posted until the owner puts the right file back.*Tell the owner\.$/
    );
    t.equal(await told(() => owner().first()), 'CONFLICT OLDER_FILE');

    // The owner's alone, as a Human, on what was shown.
    t.equal(await told(() => goOn({ credential: c.lan })), 'FORBIDDEN');
    t.equal(await told(() => goOn({ approverKind: 'delegate' })), 'FORBIDDEN');
    t.equal(await told(() => goOn({ seen: 'x' })), 'CONFLICT RULES_CHANGED');
    t.notOk(
      Object.values(AGENT_TOOLS as any).some((x: any) =>
        /older_?file/i.test(String(x?.name))
      ),
      'no agent tool'
    );
    t.equal(await now(), 'before_passkeys', 'and still nothing is open');

    const { actionId } = await goOn({ reason: 'My only backup' });
    t.equal(await now(), 'none');
    const [act] = await c.knex('ApproverAction').where({ name: actionId });
    const { lacked, rulesCopy, version } = JSON.parse(act.detail);
    t.deepEqual(
      [act.action, act.reason, act.rulesHash, rulesCopy, version],
      ['older_file_accepted', 'My only backup', null, null, null]
    );
    t.ok(lacked.length > 0, 'what the file lacks is named');
    t.ok(await approverActionVerifies(c.fyo, TOKEN, actionId), 'signed');

    // Through to a posted document, by a named approver.
    await c.decide(id, c.lan);
    await c.post(sale);
    t.ok(await c.posted(sale));

    // And nothing else is open.
    t.equal(await passkeyMode(c.fyo), true);
    t.equal(
      await told(() => c.rules(...RULE)),
      'PASSKEY_REQUIRED NO_PASSKEY',
      'no rule with the approver key alone'
    );
    t.equal(
      await told(() => owner().first()),
      'CONFLICT OLDER_FILE',
      'nor a passkey'
    );
    t.equal(await told(() => goOn()), 'CONFLICT', 'nothing left to answer');

    // Only this file, only this answer, only this copy.
    await c
      .knex('ApproverAction')
      .where({ name: actionId })
      .update({ signature: '0'.repeat(64) });
    t.equal(await now(), 'before_passkeys', 'one that the key didn’t sign');
    await older();
    t.equal(await now(), 'before_passkeys', 'another older file asks again');
    await goOn();
    t.equal(await now(), 'none');
    const keys = JSON.parse(beside.keys!);
    const more = {
      ...keys.passkeys[0],
      name: 'APK-9',
      addProof: '{"statement":{"v":"x"}}',
    };
    beside.keys = JSON.stringify({
      ...keys,
      passkeys: [...keys.passkeys, more],
    });
    t.equal(await now(), 'before_passkeys', 'so does a copy with more');
    beside.keys = JSON.stringify(keys);
    t.equal(await now(), 'none');
    beside.keys = '{';
    t.equal(await now(), 'before_passkeys', 'or one that can’t be read');
    t.equal((await rulesToConfirm(c.fyo))!.passkeysSince, null);
    await goOn();
    t.equal(await now(), 'none', 'which the owner may answer too');
    beside.keys = null;
    t.equal(await now(), 'none', 'with no copy nothing tells, as before');
    t.equal(await way(), undefined);
  })
);

withCompany(
  '360: an older file, with the copy of the rules too',
  cleared(async (t, c) => {
    const { backup, owner, now, way, goOn } = await folder(c);
    const noRules = await backup();
    await c.rules(...RULE);
    const firstRules = await backup();
    const { device } = await owner().first();
    await signer(c, device).save([rule(['owner'], '50')]);
    t.equal(await now(), 'inForce');

    // The Human hasn't said yes to a way on here: both stay stopped.
    for (const [older, what] of [
      [noRules, 'without rules'],
      [firstRules, 'with rules from before the first passkey'],
    ] as const) {
      await older();
      t.equal(await now(), 'older', what);
      t.equal(await way(), 'newestFile');
      t.equal(await told(() => goOn()), 'CONFLICT', 'not gone on with');
      t.equal(await told(() => c.confirm()), 'PASSKEY_REQUIRED NO_PASSKEY');
      t.equal(
        await told(() => c.confirm({ rules: [] })),
        'PASSKEY_REQUIRED NO_PASSKEY'
      );
      t.equal(await told(() => c.rules()), 'APPROVAL_RULES_UNVERIFIED older');
    }
  })
);

withCompany(
  '360: an older file with a passkey that counts',
  cleared(async (t, c) => {
    const { beside, backup, owner, now, way, goOn } = await folder(c);
    const person = owner();
    const { device } = await person.first();
    const older = await backup();
    t.equal(await now(), 'none', 'the copy has nothing more');
    await person.another(device, 'Laptop');
    t.equal(await now(), 'none');
    await older();
    t.equal(await now(), 'before_passkeys');
    t.equal(await way(), 'passkey', 'the owner can sign here');
    t.equal(await told(() => goOn()), 'PASSKEY_REQUIRED NO_PASSKEY');
    t.equal(await now(), 'before_passkeys');
    beside.keys = null;
    t.equal(await now(), 'none');
    await signer(c, device).save(RULE);
    t.equal(await now(), 'inForce');
  })
);

withCompany(
  '360: a company that never had a passkey',
  cleared(async (t, c) => {
    const { beside, now, way, goOn } = await folder(c);
    t.equal(await now(), 'none');
    t.equal(await told(() => goOn()), 'CONFLICT');
    const sale = await c.sale(200);
    await c.decide(await c.ask(sale), c.lan);
    await c.post(sale);
    t.ok(await c.posted(sale), 'as always');
    await saveApprovalRules(c.fyo, { rules: RULE, ...ACT });
    t.equal(beside.keys, null, 'and no copy of passkeys comes of rules');
    await c.knex('ApprovalRuleSet').update({ signature: '0'.repeat(64) });
    t.equal(await way(), 'choose', 'the owner’s key confirms, as before');
    await c.confirm();
    t.equal(await now(), 'inForce');
  })
);
