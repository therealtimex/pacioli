/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call */
/**
 * Issue 360: an older company file, from before the first passkey, beside
 * newer copies. Without rules nothing is approved or posted until the owner
 * goes on with it as it is, and that opens nothing else. All names are made up.
 */
import { createHmac } from 'crypto';
import {
  approvalRules,
  keepConfirmed,
  passkeyMode,
  rulesToConfirm,
  saveApprovalRules,
} from '../approvalRules';
import {
  acceptOlderFile,
  makeCredential,
  revokeCredential,
} from '../../server/credentials';
import { setRulesMemory } from '../keptRules';
import { passkeyState } from '../passkeyState';
import { rulesPage } from '../ruleSettings';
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

const TABLES = [
  'ApproverPasskey',
  'ApprovalRuleSet',
  'ApproverAction',
  'ApproverCredential',
  'AgentApprovalEvent',
];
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
    acceptOlderFile(c.fyo, {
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
  '360: sign-ins that the owner revoked after the backup',
  cleared(async (t, c) => {
    const { beside, backup, owner, now, goOn } = await folder(c);
    const signIn = async (id: string) =>
      (await c.knex('ApproverCredential').where({ name: id }))[0];
    const view = async () => (await rulesPage(c.fyo)).toConfirm!;
    const revokesOf = async (id: string) =>
      (await c.knex('ApproverAction').where({ action: 'credential_revoke' }))
        .map((r: any) => JSON.parse(r.detail))
        .filter((d: any) => d.credential === id);

    // Lan approves small ones beside the owner, larger ones alone.
    await c.rules(rule(['owner', c.lan], '100'), rule([c.lan], '1000'));
    const [small, large, later] = [
      await c.sale(200),
      await c.sale(2000),
      await c.sale(3000),
    ];
    await c.decide(await c.ask(small), c.lan);
    const approved = await c.ask(large);
    await c.decide(approved, c.lan);
    const older = await backup();

    const { device } = await owner().first();
    const same = beside.rules!;
    await older();
    let v = await view();
    t.deepEqual([v.endsAgain, v.cannotBeMet, v.lapses], [[], [], 0], 'nobody');
    await goOn();
    t.equal((await signIn(c.lan)).revokedAt, null, 'nobody was revoked');
    t.equal(beside.rules, same);

    // Then one is, and somebody new is named and revoked too.
    await older();
    beside.keys = null;
    const again = await owner().first();
    const kim = async (fullName: string) =>
      (await makeCredential(c.fyo, { kind: 'approver', fullName }, c.who))
        .credential.id;
    const third = await kim('Kim');
    await signer(c, again.device).save([rule(['owner', c.lan, third], '50')]);
    await revokeCredential(c.fyo, c.lan, c.who);
    await revokeCredential(c.fyo, third, c.who);
    t.equal(await now(), 'inForce');
    const newest = await backup();
    const copy = beside.rules!;
    const { revokedAt } = await signIn(c.lan);

    // A copy that today's key didn't sign says nothing about anybody.
    for (const rules of [
      JSON.stringify({ ...JSON.parse(copy), setBy: 'x' }),
      '{',
    ]) {
      await older();
      beside.rules = rules;
      v = await view();
      t.deepEqual([v.endsAgain, v.cannotBeMet, v.lapses], [[], [], 0]);
      await goOn();
      t.equal((await signIn(c.lan)).revokedAt, null, 'nor ends any sign-in');
    }

    // In this file the number of the new one is somebody else's, made before
    // the copy was there: Pacioli doesn't give a number that it names.
    await older();
    beside.rules = null;
    t.equal(await kim('Noor'), third, 'the same number');
    beside.rules = copy;
    v = await view();
    t.deepEqual(
      v.endsAgain.map(({ id, name, at }) => [id, name, Date.parse(at)]),
      [[c.lan, 'Lan', Date.parse(revokedAt)]],
      'the one that is still let in here, since when'
    );
    t.deepEqual(v.cannotBeMet, ['R2'], 'a rule for that person alone');
    t.equal(v.lapses, 2, 'what they approved and nobody posted');
    const { seen } = v;
    beside.rules = JSON.stringify({ ...JSON.parse(copy), setBy: 'x' });
    t.equal(await told(() => goOn({ seen })), 'CONFLICT RULES_CHANGED');
    beside.rules = copy;

    // Both or nothing.
    await c.knex.raw(
      `create trigger stop before update on ApproverCredential begin select raise(abort, 'no'); end`
    );
    t.notEqual(await told(() => goOn()), 'accepted');
    await c.knex.raw('drop trigger stop');
    t.equal(await now(), 'before_passkeys', 'no answer without the revokes');
    t.equal((await signIn(c.lan)).revokedAt, null);

    const { actionId } = await goOn({ reason: 'My only backup' });
    t.equal(await now(), 'inForce', 'the revoke is a version of its own');
    const lan = await signIn(c.lan);
    t.equal(Date.parse(lan.revokedAt), Date.parse(revokedAt), 'when it was');
    t.equal(lan.revokeReason, 'My only backup');
    t.equal((await signIn(third)).revokedAt, null, 'nobody else');
    const [{ detail }] = await c
      .knex('ApproverAction')
      .where({ name: actionId });
    t.deepEqual(JSON.parse(detail).signInsRevoked, [c.lan]);
    const [record] = await revokesOf(c.lan);
    t.deepEqual(
      [record.with, record.lapsed.length],
      ['older_file_accepted', 2],
      'recorded as part of it'
    );
    t.notEqual(await told(() => c.post(small)), 'accepted', 'it has lapsed');
    t.notEqual(await told(() => c.decide(approved, c.lan)), 'accepted');
    t.equal(
      (await refusal(() => c.request(later))).details?.reason ??
        (await c.view(await c.ask(later))).rules?.reason,
      'NOBODY_CAN_APPROVE',
      'as the page said of that rule'
    );

    // The pages: the rules can't be changed here, and who went on, and when.
    t.equal((await rulesPage(c.fyo)).noChange, 'older_file');
    const { wentOn } = await passkeyState(c.fyo);
    t.deepEqual([wentOn?.by, wentOn?.reason], ['human-1', 'My only backup']);
    t.ok(Math.abs(Date.now() - Date.parse(wentOn!.at)) < 60_000);
    await c
      .knex('ApproverAction')
      .where({ action: 'older_file_accepted' })
      .update({ created: '2020-01-01T00:00:00.000Z' });
    t.deepEqual(
      (await passkeyState(c.fyo)).wentOn,
      wentOn,
      'when: as it was signed'
    );

    // The newer file's copy is never written over, and it finds its own.
    await keepConfirmed(c.fyo);
    t.equal(beside.rules, copy, 'the copy stays the newer file’s');
    await newest();
    t.equal(await now(), 'inForce', 'the newest file, put back, isn’t asked');
    t.equal(beside.rules, copy);
    t.equal((await rulesPage(c.fyo)).noChange, null);
    t.equal((await passkeyState(c.fyo)).wentOn, null);
    t.ok(device && again.device);
  })
);

withCompany(
  '360: a sign-in revoked after a backup from before any rules',
  cleared(async (t, c) => {
    const { beside, backup, owner, now, goOn } = await folder(c);
    const signIn = c.knex('ApproverCredential').where({ name: c.lan });
    const older = await backup();
    await c.rules(rule(['owner', c.lan], '100'));
    await owner().first();
    await revokeCredential(c.fyo, c.lan, c.who);
    const copy = beside.rules!;
    await older();
    const v = (await rulesPage(c.fyo)).toConfirm!;
    t.deepEqual(
      [v.endsAgain.map((p) => p.id), v.cannotBeMet, v.file],
      [[c.lan], [], 'none']
    );

    // Only that list says that it was revoked here meanwhile.
    await revokeCredential(c.fyo, c.lan, c.who);
    t.equal(
      await told(() => goOn({ seen: v.seen })),
      'CONFLICT RULES_CHANGED',
      'not on what isn’t so any more'
    );
    await older();
    await goOn({ seen: v.seen });
    t.equal(await now(), 'none');
    t.ok((await signIn.clone())[0].revokedAt, 'ended without rules too');
    t.equal(beside.rules, copy);
    t.notEqual(
      await told(async () => c.decide(await c.ask(await c.sale(200)), c.lan)),
      'accepted',
      'and approves nothing'
    );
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
    const passkey = {
      at: new Date().toISOString(),
      sign: () => {
        throw new Error('no rules change');
      },
    };
    await goOn({ passkey });
    t.equal(await now(), 'none');
    const s = await passkeyState(c.fyo);
    t.equal(s.wentOn, null, 'not said where the passkey went on with it');
    // The copy's passkey is told, and can't go back: nothing here names it.
    t.deepEqual(
      [s.onlyInCopy?.links, s.onlyInCopy?.canGoBack, s.damaged],
      [1, false, null]
    );
    t.equal((await rulesPage(c.fyo)).noChange, null, 'nor are rules closed');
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
