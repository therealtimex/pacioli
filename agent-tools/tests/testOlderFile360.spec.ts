/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 360: an older company file, from before the first passkey, beside
 * newer copies. Without rules nothing is approved or posted until the owner
 * goes on with it as it is, and that opens nothing else. All names are made up.
 */
import { createHmac } from 'crypto';
import {
  approvalRules,
  goOnWithOlderFile,
  passkeyMode,
  rulesToConfirm,
  saveApprovalRules,
} from '../approvalRules';
import { revokeCredential } from '../../server/credentials';
import { setRulesMemory } from '../keptRules';
import { setPasskeysMemory } from '../passkeyMemory';
import { approverActionVerifies } from '../selfApproval';
import { canonical } from '../store';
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
  const remember = () => {
    setRulesMemory({
      read: () => beside.rules,
      write: (_, v) => void (beside.rules = v),
    });
    setPasskeysMemory({
      read: () => beside.keys,
      write: (_, v) => void (beside.keys = v),
    });
  };
  remember();
  /** As a program with the owner's key and the file, and not through Pacioli. */
  const elsewhere = async (run: () => Promise<unknown>) => {
    setRulesMemory(null);
    setPasskeysMemory(null);
    await run();
    remember();
  };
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
  return { beside, backup, owner, now, way, goOn, elsewhere };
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
    const { beside, backup, owner, now, way, goOn, elsewhere } = await folder(
      c
    );
    const noRules = await backup();
    await c.rules(rule(['owner', c.lan], '100'));
    const firstRules = await backup();
    const { device } = await owner().first();
    await signer(c, device).save([rule(['owner'], '50')]);
    t.equal(await now(), 'inForce');

    // The Human's yes, 25 December 2026: as the file is, by the owner's key.
    const copy = beside.rules!;
    const broken = [
      copy,
      '{',
      JSON.stringify({ ...JSON.parse(copy), setBy: 'x' }),
    ];
    for (const [older, own, what] of [
      [noRules, null, 'without rules'],
      [firstRules, 1, 'with rules from before the first passkey'],
    ] as const)
      for (const [i, rules] of broken.entries()) {
        const is = `${what}, copy ${i}`;
        beside.rules = rules;
        await older();
        t.equal(await now(), 'before_passkeys', is);
        const s = (await rulesToConfirm(c.fyo))!;
        t.deepEqual(
          [s.way, s.file, s.endsSignIns, s.offered.map((o) => o.from)],
          [
            'goOn',
            own ? null : 'none',
            [],
            [...(own ? ['file'] : []), ...(i === 1 ? [] : ['copy'])],
          ],
          `${is}: both are shown`
        );
        // No choice, by nobody; and no one else's answer.
        const STOPPED = 'APPROVAL_RULES_UNVERIFIED before_passkeys';
        t.equal(await told(() => c.confirm()), STOPPED, is);
        t.equal(await told(() => c.confirm({ rules: [] })), STOPPED, is);
        t.equal(await told(() => c.rules()), STOPPED, is);
        t.equal(await told(() => goOn({ credential: c.lan })), 'FORBIDDEN');
        t.equal(
          await told(() => goOn({ approverKind: 'delegate' })),
          'FORBIDDEN'
        );
        t.equal(
          await told(() => goOn({ seen: 'x' })),
          'CONFLICT RULES_CHANGED'
        );

        const { actionId } = await goOn();
        t.equal(await now(), own ? 'inForce' : 'none', is);
        const [act] = await c.knex('ApproverAction').where({ name: actionId });
        const detail = JSON.parse(act.detail);
        t.deepEqual(
          [detail.version?.version ?? null, act.rulesVersion || null],
          [own, own],
          `${is}: recorded with its own version`
        );
        t.equal(detail.rulesCopy === null, false, `${is}: and the copy's name`);
        t.ok(await approverActionVerifies(c.fyo, TOKEN, actionId), 'signed');
        t.equal(beside.rules, rules, `${is}: the newer copy stays`);

        // It opens nothing else.
        t.equal(await passkeyMode(c.fyo), true, is);
        t.equal(
          await told(() => c.rules(...RULE)),
          'PASSKEY_REQUIRED NO_PASSKEY'
        );
        t.equal(await told(() => owner().first()), 'CONFLICT OLDER_FILE');
        t.equal(await told(() => goOn()), 'CONFLICT', 'nothing left to answer');

        await older();
        t.equal(await now(), 'before_passkeys', `${is}: another one asks`);
      }

    // Its own rules hold, and a revoke still works.
    beside.rules = copy;
    await firstRules();
    await goOn();
    const sale = await c.sale(200);
    const id = await c.ask(sale);
    const others = await told(() => c.decide(id, c.minh));
    t.notEqual(others, 'accepted', others);
    await c.decide(id, c.lan);
    await c.post(sale);
    t.ok(await c.posted(sale));

    // Another copy beside it asks again, and one that is gone.
    beside.rules = JSON.stringify({ ...JSON.parse(copy), reason: 'other' });
    t.equal(await now(), 'before_passkeys', 'another copy of the rules');
    beside.rules = copy;
    t.equal(await now(), 'inForce');

    // A version put into the file after it isn't the owner's.
    const [head] = await c.knex('ApprovalRuleSet').orderBy('version', 'desc');
    await c.knex('ApprovalRuleSet').where({ name: head.name }).delete();
    t.notEqual(await now(), 'inForce', 'nor is a file without its version');
    await c.knex('ApprovalRuleSet').insert(head);
    t.equal(await now(), 'inForce');

    await elsewhere(() => c.rules(rule(['owner'], '99999')));
    t.equal(await now(), 'before_passkeys', 'nor is one from elsewhere');

    // By itself it has to be whole.
    await firstRules();
    await c.knex('ApprovalRuleSet').update({ signature: '0'.repeat(64) });
    t.notEqual(await way(), 'goOn', 'rules that today’s key didn’t sign');
    t.equal(await told(() => goOn()), 'CONFLICT');
    await firstRules();
    await c.knex('ApproverAction').update({ passkey: 'x' });
    t.notEqual(await way(), 'goOn', 'a trace of a passkey');
    t.notEqual(await told(() => goOn()), 'done');
    await noRules();
    beside.rules = null;
    t.equal(await way(), 'newestFile', 'a decision names rules it lacks');
    await c.knex('AgentApproval').update({ rulesVersion: 0, rulesHash: null });
    t.equal(await way(), 'goOn');

    // Not over the rules of a newer Pacioli, which this one can't show.
    const { signature: _, ...kept } = JSON.parse(copy);
    const newer = kept.rules.replace('{', '{"later":1,');
    for (const [content, why] of [
      [kept, 'before_passkeys'],
      [{ ...kept, rules: canonical(JSON.parse(newer)) }, 'unknown_rule'],
    ] as const) {
      await noRules();
      beside.rules = JSON.stringify({
        ...content,
        signature: createHmac('sha256', TOKEN)
          .update(
            canonical({
              v: 'rules-1',
              ...Object.fromEntries(
                Object.entries(content).filter(([, v]) => v !== null)
              ),
            })
          )
          .digest('hex'),
      });
      t.equal(await now(), why);
      if (why === 'before_passkeys')
        t.ok((await rulesToConfirm(c.fyo))!.offered[0].checked, 'as signed');
    }

    // No sign-in ends with it, whoever only a copy names.
    await noRules();
    beside.rules = JSON.stringify({ ...JSON.parse(copy), setBy: 'x' });
    const signIn = c.knex('ApproverCredential').where({ name: c.lan });
    const [{ signature }] = await signIn.clone();
    await signIn.clone().update({ signature: '0'.repeat(64) });
    t.deepEqual((await rulesToConfirm(c.fyo))!.endsSignIns, []);
    await signIn.clone().update({ signature });
    await noRules();
    beside.rules = null;

    // A trace of a passkey.
    await c.knex('ApproverAction').limit(1).update({ passkey: 'x' });
    t.equal(await way(), 'newestFile', 'also without rules');
    t.equal(await told(() => goOn()), 'PASSKEY_REQUIRED NO_PASSKEY');

    // Last, as it ends the sign-in: a revoke is a version of its own.
    beside.rules = copy;
    await firstRules();
    await goOn();
    await revokeCredential(c.fyo, c.lan, c.who);
    t.equal(await now(), 'inForce', 'a revoke goes through, and holds');
    t.equal((await c.knex('ApprovalRuleSet')).length, 2);
    t.equal(beside.rules, copy);
    t.equal(await told(() => c.rules()), 'PASSKEY_REQUIRED NO_PASSKEY');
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

    // With rules and a passkey of its own, a newer passkey beside it doesn't
    // make it one from before the passkeys.
    const later = owner();
    await later.another(device, 'Tablet');
    beside.keys = null;
    const withRules = await backup();
    await later.another(device, 'Watch');
    await withRules();
    t.equal(await now(), 'inForce', 'its rules hold, as the passkeys signed');
    t.equal(await told(() => goOn()), 'CONFLICT');
    await signer(c, device).save([rule(['owner'], '77')]);
    await withRules();
    t.equal(await now(), 'older', 'newer rules beside it are still asked for');
    t.equal(await way(), 'passkey', 'and the passkey chooses');
    t.equal(await told(() => goOn()), 'CONFLICT');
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
