/**
 * Issue 360, part 5 (the Lead's S2): which versions of the approval rules
 * count without the owner's passkey, once there is one. Whoever has the
 * approver key and can write to the company file may delete rows, change
 * them, and sign new ones with that key; what is gone can't say that it asked
 * for a passkey. All names and figures are made up (shared rule 9).
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { confirmRules, revokeCredential } from '../../server/credentials';
import {
  APPROVAL_RULE_SET,
  approvalRules,
  passkeyMode,
  rulesToConfirm,
} from '../approvalRules';
import { setRulesMemory } from '../keptRules';
import { NO_PASSKEY_COLUMNS } from '../passkeyDecision';
import { setPasskeysMemory } from '../passkeyMemory';
import { canonical } from '../store';
import { Device } from './passkeyDevice360';
import { is, Person } from './passkeyPerson360';
import { ACT, hashOf, sealed, signer } from './passkeyRules360';
import { rule, told, withCompany } from './rulesCompany359';

type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
const onDevice = (r: object) => ({ ...r, passkey: true });
const STRICT = onDevice(rule(['owner'], '100'));

function toolsOf(c: Company) {
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const table = () => c.knex(APPROVAL_RULE_SET);
  const versions = (): Promise<any[]> => table().orderBy('version');
  const state = async () => {
    const s = await approvalRules(c.fyo);
    return s.state === 'inForce'
      ? `version ${s.version}`
      : s.state === 'unverified'
      ? s.why
      : s.state;
  };
  /** A version signed with the approver key, beside Pacioli. */
  const forge = async (like: any, says: object) => {
    const { row, hash } = sealed({
      ...like,
      rules: canonical([]),
      people: null,
      cause: 'changed',
      setAside: null,
      ...NO_PASSKEY_COLUMNS,
      ...says,
    });
    await table().insert({ ...row, name: `RULES-FORGED-${row.version}` });
    return hash;
  };
  const pair = (row: any) => ({ version: row.version, hash: hashOf(row) });
  /** What the owner's key alone gets through now. */
  const alone = async () => {
    const sale = await c.sale(5000);
    const did = await told(async () => c.decide(await c.ask(sale)));
    if (did === 'accepted') await c.post(sale);
    return (await c.posted(sale)) ? 'posted' : did;
  };
  return { owner, table, versions, state, forge, pair, alone };
}
const NO = 'APPROVAL_RULES_UNVERIFIED';

for (const [how, gone, aside, why] of [
  ['the row is there', false, true, 'changed'],
  ['deleted, and put aside', true, true, 'changed'],
  ['deleted, and not put aside', true, false, 'changed'],
  ['one letter changed, and put aside', 'changed', true, 'changed'],
] as const)
  withCompany(`360: a version that asked: ${how}`, async (t, c) => {
    const { owner, table, versions, state, forge, pair, alone } = toolsOf(c);
    const { device: phone } = await owner.first();
    await signer(c, phone).save([STRICT]);
    const [first] = await versions();
    if (gone === true) await table().delete();
    if (gone === 'changed') await table().update({ reason: 'other' });
    const now = gone === 'changed' ? await versions() : [];
    await forge(first, {
      version: 2,
      prevHash: null,
      setAside: aside ? canonical([first, ...now].map(pair)) : null,
    });
    t.equal(await state(), why);
    t.equal(await alone(), `${NO} ${why}`);
    t.ok(await passkeyMode(c.fyo));
  });

withCompany('360: every version gone, and a new first one', async (t, c) => {
  const { owner, table, versions, state, forge, alone } = toolsOf(c);
  const { device: phone } = await owner.first();
  await signer(c, phone).save([STRICT]);
  const [first] = await versions();
  await table().delete();
  // Nothing recorded names the one that is gone either.
  for (const name of ['ApproverAction', 'AgentApproval', 'AgentApprovalBatch'])
    await c.knex(name).update({ rulesVersion: 0, rulesHash: null });
  await forge(first, { version: 1, prevHash: null, cause: 'set' });
  t.equal(await state(), 'changed');
  t.equal(await alone(), `${NO} changed`);
});

withCompany('360: the copy beside it changed to match', async (t, c) => {
  const kept = new Map<string, string>();
  const memory = {
    read: (id: string) => kept.get(id) ?? null,
    write: (id: string, text: string) => void kept.set(id, text),
  };
  setRulesMemory(memory);
  try {
    const { owner, table, versions, forge, pair, alone } = toolsOf(c);
    const { device: phone } = await owner.first();
    await signer(c, phone).save([STRICT]);
    const [first] = await versions();
    await table().delete();
    await forge(first, {
      version: 2,
      prevHash: null,
      setAside: canonical([pair(first)]),
    });
    const [{ name: _, ...row }] = await versions();
    for (const id of kept.keys()) kept.set(id, JSON.stringify(row));
    t.match(await alone(), new RegExp(`^${NO}`));
  } finally {
    setRulesMemory(null);
  }
});

withCompany('360: rules from before the first passkey', async (t, c) => {
  const { owner, table, versions, state, forge, pair, alone } = toolsOf(c);
  await c.rules(rule(['owner'], '100'));
  await c.rules(rule(['owner'], '200'));
  const [one, two] = await versions();
  // Before there was one, the owner put versions aside whose rows are gone.
  await table().delete();
  const s = (await rulesToConfirm(c.fyo))!;
  await confirmRules(c.fyo, {
    choice: { rules: [rule(['owner'], '300')] },
    seen: s.seen,
    ...ACT,
  });
  const [head] = await versions();
  t.ok(JSON.parse(head.setAside).length >= 1);
  await c.rules(rule(['owner'], '400'));
  const { device: phone, chain } = await owner.first();
  const [, last] = await versions();
  t.deepEqual(chain.rules, pair(last), 'the first passkey names the head');
  t.equal(await state(), `version ${last.version}`, 'they stay in force');
  t.equal(await alone(), 'posted');

  await signer(c, phone).save([STRICT]);
  t.equal(await state(), `version ${last.version + 1}`);
  // One from before them, and one from after, both gone.
  const [, , strict] = await versions();
  await table().where({ version: strict.version }).delete();
  await forge(last, {
    version: strict.version + 1,
    prevHash: null,
    setAside: canonical([one, two, head, last, strict].map(pair)),
  });
  t.equal(await state(), 'changed');
  await table()
    .where({ version: strict.version + 1 })
    .delete();
  // One that follows the last from before is not from before.
  await forge(last, { version: last.version + 1, prevHash: hashOf(last) });
  t.equal(await state(), 'changed');
});

withCompany('360: the version that the passkey names is gone', async (t, c) => {
  const { owner, table, versions, state, alone } = toolsOf(c);
  await c.rules(rule(['owner'], '6000'));
  await owner.first();
  t.equal(await state(), 'version 1');
  const [row] = await versions();
  await table().update({ reason: 'other' });
  t.equal(await alone(), `${NO} unsigned`, 'one letter');
  await table().delete();
  for (const name of ['ApproverAction', 'AgentApproval', 'AgentApprovalBatch'])
    await c.knex(name).update({ rulesVersion: 0, rulesHash: null });
  t.notEqual(await state(), 'none', 'the passkey says that there was one');
  t.equal((await rulesToConfirm(c.fyo))!.why, 'older');
  t.match(await alone(), new RegExp(`^${NO}`));
  await table().insert(row);
  t.equal(await state(), 'version 1');
});

withCompany('360: one put in its place, or above it', async (t, c) => {
  const { owner, table, versions, state, forge, pair, alone } = toolsOf(c);
  await c.rules(rule(['owner'], '100'));
  await c.rules(rule(['owner'], '200'));
  const [one, two] = await versions();
  const { device: phone } = await owner.first();
  await table().delete();
  for (const name of ['ApproverAction', 'AgentApproval', 'AgentApprovalBatch'])
    await c.knex(name).update({ rulesVersion: 0, rulesHash: null });
  // Its number, or a lower one, makes none a version from before.
  for (const version of [1, 2]) {
    await forge(one, {
      version,
      prevHash: null,
      setAside: canonical([pair(one), pair(two)]),
    });
    t.equal(await state(), 'changed', `version ${version}`);
    t.equal(await alone(), `${NO} changed`);
    await table().delete();
  }

  // The owner says which rules apply, with the passkey. That is enough.
  const s = (await rulesToConfirm(c.fyo))!;
  await signer(c, phone).signed((passkey) =>
    confirmRules(c.fyo, {
      choice: { rules: [STRICT] },
      seen: s.seen,
      ...ACT,
      passkey,
    })
  );
  t.match(await state(), /^version/, 'what the passkey names is put aside');
  const [now] = await versions();
  t.deepEqual(JSON.parse(now.setAside), [pair(two)]);
});

withCompany('360: a version saved while the device is asked', async (t, c) => {
  const { owner, state } = toolsOf(c);
  await c.rules(rule(['owner'], '100'));
  const phone = new Device();
  const shown = await owner.start({ kind: 'first', deviceName: 'Phone' });
  const asked = await owner.make(await owner.type(shown), phone);
  await c.rules(rule(['owner'], '200'));
  t.equal(await told(() => owner.sign(asked, phone)), 'CONFLICT RULES_CHANGED');
  t.equal(await state(), 'version 2', 'and it needs nothing');
  t.notOk(await passkeyMode(c.fyo));
  await owner.first(phone);
  t.equal(await state(), 'version 2');
});

withCompany(
  '360: rules that can’t be trusted at the first one',
  async (t, c) => {
    const { owner, table, versions, state } = toolsOf(c);
    await c.rules(rule(['owner'], '100'));
    await table().update({ reason: 'other' });
    t.notEqual(await state(), 'version 1');
    const { chain, device: phone } = await owner.first();
    t.equal(chain.rules, null, 'it vouches for none');
    const s = (await rulesToConfirm(c.fyo))!;
    const confirm = (passkey?: any) =>
      confirmRules(c.fyo, {
        choice: { rules: [STRICT] },
        seen: s.seen,
        ...ACT,
        passkey,
      });
    t.equal(await told(confirm), 'PASSKEY_REQUIRED NO_PASSKEY');
    await signer(c, phone).signed(confirm);
    t.equal((await versions()).length, 2);
    t.match(await state(), /^version/);
  }
);

withCompany(
  '360: a revoke, and the version after asking ends',
  async (t, c) => {
    const { owner, table, versions, state, forge, pair, alone } = toolsOf(c);
    const { device: phone } = await owner.first();
    const { save } = signer(c, phone);
    await save([onDevice(rule(['owner', c.lan, c.minh], '100'))]);
    await revokeCredential(c.fyo, c.minh, c.who);
    t.equal(await state(), 'version 2', 'a revoke needs none');

    // January: asking ends. A revoke in between changes nothing about that.
    await save([rule(['owner', c.lan], '100')]);
    t.notOk(await passkeyMode(c.fyo));
    await revokeCredential(c.fyo, c.lan, c.who);
    t.equal(await state(), 'version 4');
    t.notOk(await passkeyMode(c.fyo), 'still ended');
    await c.rules(rule(['owner'], '7'));
    t.equal(await state(), 'version 5', 'the next one, by the key alone');
    t.ok(await passkeyMode(c.fyo), 'and then it asks again');
    t.equal(
      await told(() => c.rules(rule(['owner'], '8'))),
      'PASSKEY_REQUIRED NO_PASSKEY'
    );
    const five = (await versions())[4];
    await forge(five, { version: 6, prevHash: hashOf(five) });
    t.equal(await state(), 'changed', 'nor beside Pacioli');
    await table().where({ version: 6 }).delete();

    // February: asked for again. Those versions are deleted, and one written
    // after January's.
    await save([STRICT]);
    const february = (await versions())[5];
    for (const named of [true, false]) {
      await table().where('version', '>', 4).delete();
      if (!named)
        for (const name of [
          'ApproverAction',
          'AgentApproval',
          'AgentApprovalBatch',
        ])
          await c
            .knex(name)
            .where('rulesVersion', '>', 4)
            .update({ rulesVersion: 0, rulesHash: null });
      const january = (await versions())[3];
      await forge(five, {
        version: 5,
        prevHash: hashOf(january),
        setAside: canonical([five, february].map(pair)),
      });
      t.equal(
        await state(),
        'changed',
        `named by a decision: ${String(named)}`
      );
      t.equal(await alone(), `${NO} changed`);
    }
  }
);

withCompany('360: the passkeys gone, what they signed left', async (t, c) => {
  const { owner, table, versions, state, forge, alone } = toolsOf(c);
  await c.rules(rule(['owner'], '6000'));
  t.equal(await alone(), 'posted', 'read before there is a passkey');
  const { device: phone } = await owner.first();
  await signer(c, phone).save([STRICT]);
  const [first, strict] = await versions();
  await c.knex('ApproverPasskey').delete();
  await c
    .knex('SingleValue')
    .whereIn('fieldname', ['passkeyChainId', 'recoveryPublicKey'])
    .delete();
  await table().where({ version: strict.version }).delete();
  for (const name of ['ApproverAction', 'AgentApproval', 'AgentApprovalBatch'])
    await c
      .knex(name)
      .where({ rulesVersion: strict.version })
      .update({ rulesVersion: 0, rulesHash: null });
  await forge(first, { version: 2, prevHash: hashOf(first) });
  t.equal(await state(), 'passkeys_damaged', 'by the recorded actions');
  t.equal(await alone(), `${NO} passkeys_damaged`);
  t.ok(await passkeyMode(c.fyo));

  // One signed decision is enough.
  await c.knex('ApproverAction').delete();
  const { name } = (await c.knex('AgentApproval').first('name')) as any;
  const one = () => c.knex('AgentApproval').where({ name });
  await one().update({ passkey: 'x' });
  t.equal(await state(), 'passkeys_damaged', 'by a decision');
  // With that gone too, the file is like one that never had any.
  await one().update({ passkey: null });
  t.equal(await state(), 'version 2');
  t.notOk(await passkeyMode(c.fyo));
});

const NOT_NULL = {
  createdBy: 'x',
  modifiedBy: 'x',
  created: '2026-03-02T00:00:00.000Z',
  modified: '2026-03-02T00:00:00.000Z',
};
/** Each kind of thing that tells of a passkey, put into a file without any. */
const TRACES: Record<string, (c: Company) => Promise<unknown>> = {
  ...Object.fromEntries(
    ['passkeyChainId', 'recoveryPublicKey'].map((fieldname) => [
      `the setting ${fieldname}`,
      (c: Company) =>
        c.knex('SingleValue').insert({
          name: `x-${fieldname}`,
          parent: 'AccountingSettings',
          fieldname,
          value: 'x',
          ...NOT_NULL,
        }),
    ])
  ),
  ...Object.fromEntries(
    [
      'passkey_first',
      'passkey_new_chain',
      'passkey_add',
      'passkey_recovered',
    ].map((action) => [
      `the action ${action}`,
      async (c: Company) => {
        const [one] = await c.knex('ApproverAction').limit(1);
        await c
          .knex('ApproverAction')
          .insert({ ...one, name: 'APA-TRACE', action });
      },
    ])
  ),
  ...Object.fromEntries(
    ['AgentApproval', 'ApproverAction', 'AgentApprovalBatch'].flatMap((table) =>
      ['passkey', 'passkeyStatement', 'passkeyAssertion'].map((column) => [
        `${table}.${column}`,
        (c: Company) => c.knex(table).update({ [column]: 'x' }),
      ])
    )
  ),
  'a change that waited': (c) =>
    c.knex('ApproverChange').insert({
      name: 'CHG-1',
      route: 'POST /x',
      member: 'x',
      new: '{}',
      reason: 'x',
      proposedBy: 'owner',
      proposedAt: '2026-03-02T00:00:00.000Z',
      status: 'lapsed',
      ...NOT_NULL,
    }),
  'a rule that asks for one': async (c) => {
    const [row] = await c.knex(APPROVAL_RULE_SET);
    const rules = canonical([{ ...JSON.parse(row.rules)[0], passkey: true }]);
    await c.knex(APPROVAL_RULE_SET).update(sealed({ ...row, rules }).row);
  },
  'a version that names one': async (c) => {
    const [row] = await c.knex(APPROVAL_RULE_SET);
    await c
      .knex(APPROVAL_RULE_SET)
      .update(sealed({ ...row, passkey: 'x', passkeyStatement: '{}' }).row);
  },
  'the copy beside the file': () =>
    Promise.resolve(
      setPasskeysMemory({
        read: () => '{"passkeys":[],"acts":[]}',
        write: () => undefined,
      })
    ),
};

const WHY: Record<string, string> = {
  'a rule that asks for one': 'changed',
  'a version that names one': 'changed',
  'the copy beside the file': 'older',
};

// Passkey mode and the rules' reader count the same things. Where the mode is
// on, a version by the key alone is in force only from before the passkeys.
for (const [what, put] of Object.entries(TRACES))
  withCompany(`360: only ${what} tells of a passkey`, async (t, c) => {
    const { state } = toolsOf(c);
    await c.rules(rule(['owner'], '6000'));
    // Something of each table, as a company that approves has it.
    await c.decide(await c.ask(await c.sale(10)));
    await c.askAll(await c.sale(10), await c.sale(20));
    t.equal(await state(), 'version 1');
    t.notOk(await passkeyMode(c.fyo));
    try {
      await put(c);
      t.ok(await passkeyMode(c.fyo), 'the mode is on');
      const now = await state();
      t.equal(now, WHY[what] ?? 'passkeys_damaged', 'and no rules hold');
      t.equal(
        await told(async () => c.decide(await c.ask(await c.sale(10)))),
        `${NO} ${now}`
      );
    } finally {
      setPasskeysMemory(null);
    }
  });

withCompany('360: asking had ended, then a chain of its own', async (t, c) => {
  const { owner, state, table, versions, forge } = toolsOf(c);
  const { device: phone } = await owner.first();
  const { save } = signer(c, phone);
  await save([STRICT]);
  await save([rule(['owner'], '6000')]);
  t.notOk(await passkeyMode(c.fyo));
  const tablet = new Device();
  let step = await owner.start({
    kind: 'chain',
    by: await owner.name(phone),
    deviceName: 'New',
  });
  step = await owner.make(await owner.type(step), tablet);
  step = await owner.sign(step, phone);
  is(await owner.sign(step, tablet), 'done');
  t.equal(await state(), 'version 2', 'what it names stays in force');
  t.ok(await passkeyMode(c.fyo), 'whoever registers one wants it asked for');
  t.equal(
    await told(() => c.rules(rule(['owner'], '7000'))),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  const [, two] = await versions();
  await forge(two, { version: 3, prevHash: hashOf(two) });
  t.equal(await state(), 'changed');
  await table().where({ version: 3 }).delete();
});

withCompany('360: the first passkey’s row is damaged', async (t, c) => {
  const { owner, state, alone } = toolsOf(c);
  await c.rules(rule(['owner'], '6000'));
  await owner.first();
  t.equal(await alone(), 'posted');
  const [row] = await c.knex('ApproverPasskey');
  for (const [what, edit] of [
    ['another version named', (s: any) => (s.statement.rules.version = 2)],
    ['none named', (s: any) => (s.statement.rules = null)],
    ['nothing said', (s: any) => delete s.statement.rules],
  ] as const) {
    const proof = JSON.parse(row.addProof);
    edit(proof);
    await c.knex('ApproverPasskey').update({ addProof: JSON.stringify(proof) });
    t.equal(await state(), 'passkeys_damaged', what);
  }
  await c.knex('ApproverPasskey').delete();
  t.equal(await alone(), `${NO} passkeys_damaged`, 'the settings still say so');
  await c.knex('ApproverPasskey').insert(row);
  t.equal(await alone(), 'posted');
});

withCompany(
  '360: an older file with rules, beside newer passkeys',
  async (t, c) => {
    const { state, alone } = toolsOf(c);
    await c.rules(rule(['owner'], '6000'));
    t.equal(await state(), 'version 1');
    setPasskeysMemory({
      read: () => '{"passkeys":[],"acts":[]}',
      write: () => undefined,
    });
    try {
      t.equal(await state(), 'older');
      t.match(await alone(), new RegExp(`^${NO}`));
      t.equal((await rulesToConfirm(c.fyo))!.way, 'newestFile');
    } finally {
      setPasskeysMemory(null);
    }
    t.equal(await state(), 'version 1');
  }
);

withCompany('360: stop asking for passkeys', async (t, c) => {
  const { owner, versions, state, alone } = toolsOf(c);
  const { device: phone } = await owner.first();
  const { signed } = signer(c, phone);
  const { saveApprovalRules } = await import('../approvalRules');
  const stop = (rules: object[]) =>
    signed((passkey) =>
      saveApprovalRules(c.fyo, { rules, ...ACT, passkey, stopAsking: true })
    );
  t.equal(await state(), 'none');
  t.ok(await passkeyMode(c.fyo));
  t.equal(await told(() => stop([STRICT])), 'VALIDATION_ERROR');
  t.equal(
    await told(() =>
      saveApprovalRules(c.fyo, { rules: [], ...ACT, stopAsking: true })
    ),
    'PASSKEY_REQUIRED NO_PASSKEY'
  );
  t.ok((await stop([])).changed, 'a version without any rule');
  t.equal(await state(), 'version 1');
  t.notOk(await passkeyMode(c.fyo));
  t.notOk((await stop([])).changed, 'once');
  t.equal(await alone(), 'posted');
  await c.rules(rule(['owner'], '9000'));
  t.ok(await passkeyMode(c.fyo));
  const same = JSON.parse((await versions())[1].rules).map(
    ({ id: _, ...r }: any) => r
  );
  t.ok((await stop(same)).changed, 'with the same rules as before');
  t.notOk(await passkeyMode(c.fyo));
});
