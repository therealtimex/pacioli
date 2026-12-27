/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-return */
/**
 * Issue 403: customs papers are approved by a person, and stand with the
 * decision. What changed since the request is seen then (core-dev, 27
 * December). Synthetic company, amounts in million đồng.
 */
import {
  CUSTOMS_BOOKING,
  CUSTOMS_DECLARATION,
  CUSTOMS_SLIP,
} from 'models/regionalModels/vn/customs';
import test from 'tape';
import { decideApproval, describeApproval, getApproval } from '../approvals';
import { invokeAgentTool } from '../invoke';
import { companyToday } from 'models/companyTimeZone';
import { dateFromISO } from '../money';
import { customsRecords } from '../vat/customsRecords';
import { company, MONTHLY } from './carCompany381';
import { book, declare, numbered, slip } from './customsPapers403';
import { undone } from '../postingTrial';
import { knexOf } from './dbFailures';
import { Any, closeAll, TOKEN } from './vatCompany287';
import type { Company } from './vatFiled403';

const dong = (v: number) => String(Math.round(v * 1e6));
const person = {
  decision: 'approve' as const,
  approverId: 'Chủ',
  approverKind: 'human' as const,
  reason: 'test',
};
const refused = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e as Any;
  }
};
let seq = 0;
const ask = async (c: Company, schemaName: string, name: string, more = {}) =>
  (
    await invokeAgentTool(c.fyo, 'request_approval', {
      idempotencyKey: `customs-403-${(seq += 1)}`,
      agentId: 'agent',
      reason: 'test',
      schemaName,
      name,
      ...more,
    })
  ).result as Any;
const decide = (c: Company, id: string, more: Any = {}) =>
  decideApproval(c.fyo, id, { ...person, ...more }, TOKEN);

const draft = async (c: Company, schema: string, values: Any) => {
  const doc = c.fyo.doc.getNewDoc(schema, values) as Any;
  await doc.sync();
  return doc;
};
/** The papers of one import as an agent enters them: all drafts. */
const papers = async (c: Company, n: number, day = '2026-08-10') => {
  const booked = await c.entry(day, [
    ['1331', 8],
    ['33312', -8],
  ]);
  const paid = await c.entry(day, [
    ['33312', 8],
    ['1121', -8],
  ]);
  const declaration = await draft(c, CUSTOMS_DECLARATION, {
    declarationNo: numbered(n),
    date: dateFromISO(day),
    party: 'NCC',
    rows: [{ goods: 'Máy', customsValue: dong(80), vat: dong(8) }],
  });
  const booking = await draft(c, CUSTOMS_BOOKING, {
    declaration: declaration.name,
    entry: booked.name,
  });
  const slip = await draft(c, CUSTOMS_SLIP, {
    slipNo: `S${n}`,
    date: dateFromISO(day),
    declaration: declaration.name,
    vat: dong(8),
    paidBy: paid.name,
  });
  return { booked, paid, declaration, booking, slip };
};
/** Each record: submitted, cancelled. */
const stand = async (c: Company, p: Awaited<ReturnType<typeof papers>>) => {
  const of = async (schema: string, doc: Any) => {
    const [r] = (await c.fyo.db.getAllRaw(schema, {
      fields: ['submitted', 'cancelled'],
      filters: { name: doc.name },
    })) as Any[];
    return r.cancelled ? 'cancelled' : r.submitted ? 'stands' : 'draft';
  };
  return [
    await of(CUSTOMS_DECLARATION, p.declaration),
    await of(CUSTOMS_BOOKING, p.booking),
    await of(CUSTOMS_SLIP, p.slip),
  ];
};
const DRAFTS = ['draft', 'draft', 'draft'];
const STAND = ['stands', 'stands', 'stands'];

test('403: a person approves the papers, and all of them stand', async (t) => {
  const c = await company(MONTHLY);
  const p = await papers(c, 1);
  const asked = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
  const { id, action, customs } = asked.approval;
  t.deepEqual(
    [
      action,
      customs.declarationNo,
      customs.vat,
      customs.vatPaid,
      customs.status,
      customs.entries.map((e: Any) => e.status),
    ],
    ['confirm', numbered(1), dong(8), dong(8), 'draft', ['posted', 'posted']],
    'what is shown to who decides'
  );
  t.deepEqual(asked.customs, customs, 'and to the agent');
  t.deepEqual(await stand(c, p), DRAFTS, 'the request changes nothing');
  const again = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
  t.deepEqual([again.alreadyRequested, again.approval.id], [true, id]);

  const delegate = await refused(
    decide(c, id, { approverKind: 'delegate', approverId: 'Delegate' })
  );
  t.equal(delegate?.details?.reason, 'CUSTOMS_NEEDS_PERSON');
  t.deepEqual(await stand(c, p), DRAFTS, 'not by a Delegate');

  await decide(c, id);
  t.deepEqual(await stand(c, p), STAND);
  const used = (await getApproval(c.fyo, id)) as Any;
  t.deepEqual(
    [used.status, !!used.consumedAt, used.consumedByKey],
    ['approved', true, `decide:${String(id)}`],
    'used by the decision itself'
  );
  const twice = await refused(ask(c, CUSTOMS_DECLARATION, p.declaration.name));
  t.match(String(twice?.message), /approved already/);

  // Taken back: also by a person, and all of them.
  const back = await ask(c, CUSTOMS_DECLARATION, p.declaration.name, {
    action: 'cancel',
  });
  t.deepEqual(await stand(c, p), STAND, 'asked, and still there');
  const no = await refused(
    decide(c, back.approval.id, {
      approverKind: 'delegate',
      approverId: 'Delegate',
    })
  );
  t.equal(no?.details?.reason, 'CUSTOMS_NEEDS_PERSON');
  await decide(c, back.approval.id);
  t.deepEqual(await stand(c, p), ['cancelled', 'cancelled', 'cancelled']);
  await closeAll();
  t.end();
});

test('403: an entry’s approval names the customs papers, which come after it', async (t) => {
  const c = await company(MONTHLY);
  const p = await papers(c, 1);
  // An entry that isn't posted yet, for a second declaration.
  const entry = await draft(c, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-10'),
    accounts: p.booked.accounts.map((a: Any) => ({
      account: a.account,
      debit: a.debit,
      credit: a.credit,
    })),
  });
  const two = await draft(c, CUSTOMS_DECLARATION, {
    declarationNo: numbered(2),
    date: dateFromISO('2026-08-10'),
    party: 'NCC',
    rows: [{ goods: 'Máy', customsValue: dong(80), vat: dong(8) }],
  });
  await draft(c, CUSTOMS_BOOKING, {
    declaration: two.name,
    entry: entry.name,
  });
  const posting = (await ask(c, 'JournalEntry', entry.name)).approval;
  const shown = async (id: string) =>
    (await describeApproval(
      c.fyo,
      (await getApproval(c.fyo, id)) as Any
    )) as Any;
  t.deepEqual((await shown(posting.id)).forCustoms, [
    { declarationNo: numbered(2), part: 'entry' },
  ]);
  const early = await refused(ask(c, CUSTOMS_DECLARATION, two.name));
  t.match(String(early?.message), /isn't posted/, 'the entry comes first');
  const other = await draft(c, 'JournalEntry', {
    entryType: 'Journal Entry',
    date: dateFromISO('2026-08-11'),
    accounts: entry.accounts.map((a: Any) => ({
      account: a.account,
      debit: a.debit,
      credit: a.credit,
    })),
  });
  t.notOk(
    'forCustoms' in
      (await shown((await ask(c, 'JournalEntry', other.name)).approval.id)),
    'an entry that no papers name reads as before'
  );
  await closeAll();
  t.end();
});

test('403: an agent makes no papers stand, nor takes them back', async (t) => {
  const c = await company(MONTHLY);
  const p = await papers(c, 1);
  const { name } = p.declaration;
  const { id } = (await ask(c, CUSTOMS_DECLARATION, name)).approval;
  const tool = (of: string, more: Any) =>
    refused(
      invokeAgentTool(c.fyo, of, {
        idempotencyKey: `customs-403-${(seq += 1)}`,
        agentId: 'agent',
        reason: 'test',
        ...more,
      })
    );
  const it = { schemaName: CUSTOMS_DECLARATION, name };
  const every = async (was: string[], when: string) => {
    for (const [of, more, field] of [
      ['submit_document', it, 'schemaName'],
      ['cancel_document', it, 'schemaName'],
      [
        'request_batch_approval',
        { documents: [it] },
        'documents[0].schemaName',
      ],
    ] as [string, Any, string][]) {
      const no = await tool(of, more);
      t.deepEqual(
        no?.details?.issues?.map((x: Any) => x.field),
        [field],
        `${of} doesn’t take them, ${when}`
      );
    }
    t.deepEqual(await stand(c, p), was, `as before, ${when}`);
  };
  await every(DRAFTS, 'asked');
  await decide(c, id);
  await every(STAND, 'approved');
  await ask(c, CUSTOMS_DECLARATION, name, { action: 'cancel' });
  await every(STAND, 'its cancel asked');
  await closeAll();
  t.end();
});

test('403: what changed after the request is refused, and nothing stands', async (t) => {
  const c = await company(MONTHLY);
  const change = async (n: number, how: (p: Any) => Promise<unknown>) => {
    const p = await papers(c, n);
    const { approval } = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
    await how(p);
    const e = await refused(decide(c, approval.id));
    const now = (await getApproval(c.fyo, approval.id)) as Any;
    return [
      e?.code,
      e?.details?.reason ?? null,
      now.status,
      (await stand(c, p)).join(),
    ];
  };
  t.deepEqual(
    await change(11, async (p) => {
      const d = (await c.fyo.doc.getDoc(
        CUSTOMS_DECLARATION,
        p.declaration.name,
        { skipDocumentCache: true }
      )) as Any;
      await d.rows[0].set('vat', dong(7));
      await d.sync();
    }),
    ['APPROVAL_STALE', null, 'pending', DRAFTS.join()],
    'the declaration'
  );
  t.deepEqual(
    await change(12, async (p) => {
      const s = (await c.fyo.doc.getDoc(CUSTOMS_SLIP, p.slip.name, {
        skipDocumentCache: true,
      })) as Any;
      await s.set('slipNo', 'S-other');
      await s.sync();
    }),
    ['APPROVAL_STALE', null, 'pending', DRAFTS.join()],
    'a slip that it takes along'
  );
  t.deepEqual(
    await change(13, async (p) => p.booked.cancel()),
    [
      'BUSINESS_RULE_VIOLATION',
      'CUSTOMS_ENTRY_NOT_POSTED',
      'pending',
      DRAFTS.join(),
    ],
    'the entry that booked it was cancelled'
  );
  // What only the papers' own rules refuse, once a person decides.
  t.deepEqual(
    await change(14, async () => {
      const same = await papers(c, 14);
      const other = await ask(c, CUSTOMS_DECLARATION, same.declaration.name);
      await decide(c, other.approval.id);
    }),
    [
      'BUSINESS_RULE_VIOLATION',
      'CUSTOMS_WOULD_REFUSE',
      'pending',
      DRAFTS.join(),
    ],
    'the same number was approved in between'
  );
  const [{ name: open }] = (await c.fyo.db.getAllRaw('AgentApproval', {
    fields: ['name'],
    filters: { status: 'pending' },
    orderBy: 'created',
    order: 'desc',
    limit: 1,
  })) as Any[];
  await decide(c, open, { decision: 'reject' });
  t.equal(((await getApproval(c.fyo, open)) as Any).status, 'rejected');
  await closeAll();
  t.end();
});

test('403: papers wait for their entries', async (t) => {
  const c = await company(MONTHLY);
  const p = await papers(c, 21);
  await p.paid.cancel();
  const e = await refused(ask(c, CUSTOMS_DECLARATION, p.declaration.name));
  t.deepEqual(
    [e?.details?.reason, e?.details?.entry],
    ['CUSTOMS_ENTRY_NOT_POSTED', p.paid.name]
  );
  const slip = await refused(ask(c, CUSTOMS_SLIP, p.slip.name));
  t.equal(slip?.details?.reason, 'CUSTOMS_DECLARATION_NOT_APPROVED');
  const post = await refused(
    ask(c, CUSTOMS_DECLARATION, p.declaration.name, { action: 'submit' })
  );
  t.match(String(post?.message), /approved with action "confirm"/);
  await closeAll();
  t.end();
});

test('403: a request refuses what the papers themselves would refuse', async (t) => {
  const c = await company(MONTHLY);
  const stands = async (n: number) => {
    const p = await papers(c, n);
    const { approval } = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
    await decide(c, approval.id);
    return p;
  };
  /** Papers whose slips are changed, or more of them. */
  const slipOf = (p: Any, more: Any) =>
    draft(c, CUSTOMS_SLIP, {
      slipNo: 'more',
      date: dateFromISO('2026-08-10'),
      declaration: p.declaration.name,
      vat: dong(1),
      paidBy: p.paid.name,
      ...more,
    });
  const other = await stands(41);
  const small = await draft(c, CUSTOMS_DECLARATION, {
    declarationNo: numbered(50),
    date: dateFromISO('2026-08-10'),
    party: 'NCC',
    rows: [{ goods: 'Máy', customsValue: dong(80), vat: dong(8) }],
  });
  const cases: [string, () => Promise<[string, Any]>, RegExp | null][] = [
    [
      'good',
      async () => [CUSTOMS_DECLARATION, (await papers(c, 42)).declaration],
      null,
    ],
    [
      'entered twice',
      async () => [CUSTOMS_DECLARATION, (await papers(c, 41)).declaration],
      /is entered already/,
    ],
    [
      'two slips have more than the declaration',
      async () => {
        const p = await papers(c, 43);
        await slipOf(p, {});
        return [CUSTOMS_DECLARATION, p.declaration];
      },
      /more VAT than declaration/,
    ],
    [
      'one slip twice',
      async () => {
        const p = await papers(c, 44);
        await slipOf(p, { slipNo: 'S44', vat: dong(0) });
        return [CUSTOMS_DECLARATION, p.declaration];
      },
      /S44 is entered for .* already/,
    ],
    [
      'paid by an entry with nothing on 33312',
      async () => {
        const wrong = await c.entry('2026-08-10', [
          ['6422', 1],
          ['1121', -1],
        ]);
        await slipOf({ declaration: small, paid: wrong }, {});
        return [CUSTOMS_DECLARATION, small];
      },
      /takes nothing off 33312/,
    ],
    [
      'booked by an entry without input VAT',
      async () => {
        const p = await papers(c, 45);
        const its = await c.fyo.doc.getDoc(CUSTOMS_BOOKING, p.booking.name);
        await its.setAndSync('entry', p.paid.name);
        return [CUSTOMS_DECLARATION, p.declaration];
      },
      /puts no VAT on 1331 or 1332/,
    ],
    [
      'a second booking, later',
      async () => [
        CUSTOMS_BOOKING,
        await draft(c, CUSTOMS_BOOKING, {
          declaration: other.declaration.name,
          entry: other.booked.name,
        }),
      ],
      /has its entry already/,
    ],
    [
      'a slip too many, later',
      async () => [CUSTOMS_SLIP, await slipOf(other, {})],
      /more VAT than declaration/,
    ],
  ];
  for (const [what, make, expected] of cases) {
    const [schemaName, doc] = await make();
    const said = await refused(ask(c, schemaName, doc.name));
    if (expected) t.match(String(said?.message), expected, what);
    else t.equal(said, null, what);
    // What they say when they are made to stand, one after the other.
    const its = async (schema: string) =>
      (
        (await c.fyo.db.getAllRaw(schema, {
          fields: ['name'],
          filters: { declaration: doc.name },
        })) as { name: string }[]
      ).map((x) => [schema, x.name]);
    const all = [
      [schemaName, doc.name as string],
      ...(schemaName === CUSTOMS_DECLARATION
        ? [...(await its(CUSTOMS_BOOKING)), ...(await its(CUSTOMS_SLIP))]
        : []),
    ];
    const tried = await refused(
      undone(
        c.fyo,
        async () => {
          for (const [schema, name] of all)
            await (
              await c.fyo.doc.getDoc(schema, name, { skipDocumentCache: true })
            ).submit();
        },
        ''
      )
    );
    t.equal(
      tried === null,
      said === null,
      `${what}: standing says ${String(tried?.message ?? 'yes')}`
    );
    if (tried)
      t.ok(
        String(said?.message).includes(String(tried.message).trim()),
        'the same words'
      );
  }
  await closeAll();
  t.end();
});

test('403: only what a person approved counts, as it was approved', async (t) => {
  const c = await company(MONTHLY);
  const papersOf = async (n: number, day?: string) => {
    const p = await papers(c, n, day);
    const { approval } = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
    await decide(c, approval.id);
    return { ...p, approval: approval.id as string };
  };
  const raw = async (table: string, set: string, name: string) =>
    (await knexOf(c.fyo)).raw(`UPDATE "${table}" SET ${set} WHERE name = ?`, [
      name,
    ]);
  /** [declarations, with their booking and slips; the ones not approved] */
  const now = async () => {
    const { declarations, unapproved, unchecked } = await customsRecords(c.fyo);
    return [
      declarations
        .map((d) => [d.number, !!d.entry, d.slips.length] as const)
        .sort((a, b) => a[0].localeCompare(b[0])),
      unapproved,
      ...(unchecked.length ? [unchecked] : []),
    ];
  };
  const no = numbered;
  // On the return of the month that isn't due yet.
  const today = await companyToday(c.fyo);
  const month = today.slice(0, 7);
  const one = await papersOf(31, today);
  t.deepEqual(await now(), [[[no(31), true, 1]], []]);

  // Another approver key since: it was checked when it was used.
  const [{ keyId, signature }] = (await c.fyo.db.getAllRaw('AgentApproval', {
    fields: ['keyId', 'signature'],
    filters: { name: one.approval },
  })) as Any[];
  await raw('AgentApproval', "keyId = 'earlier-key'", one.approval);
  t.deepEqual(await now(), [[[no(31), true, 1]], []], 'it still verifies');
  /** What the return says of them. */
  const said = async (period: string) =>
    ((await c.read(period)).ret.issues as Any[])
      .filter((x) => x.code === 'IMPORT_NOT_CHECKED')
      .map((x) => x.declarations);
  t.deepEqual(await said(month), []);
  // Signed with a key that was replaced, or made up: nobody can tell.
  await raw('AgentApproval', "signature = 'x'", one.approval);
  t.deepEqual(
    await now(),
    [[[no(31), true, 1]], [], [no(31)]],
    'an earlier key: it counts, and is known'
  );
  t.deepEqual(await said(month), [[no(31)]], 'its return says it');
  t.deepEqual(await said('2026-08'), [], 'another one doesn’t');
  await raw(
    'AgentApproval',
    `keyId = '${String(keyId)}', signature = '${signature}'`,
    one.approval
  );
  t.deepEqual(await now(), [[[no(31), true, 1]], []], 'as it was');

  // Each by itself, one after the other, approved each time.
  const d = await declare(c, 32, '2026-08-11', [{ value: 80, vat: 8 }]);
  await book(c, d, one.booked);
  await slip(c, d, 'S32', '2026-08-11', 8, one.paid);
  t.deepEqual((await now())[0], [
    [no(31), true, 1],
    [no(32), true, 1],
  ]);

  // Changed or entered outside Pacioli.
  await raw('CustomsSlip', `vat = '${dong(9)}'`, one.slip.name);
  t.deepEqual(
    await now(),
    [
      [
        [no(31), true, 0],
        [no(32), true, 1],
      ],
      [no(31)],
    ],
    'its slip was changed: only that is out, and said'
  );
  await raw('CustomsDeclarationLine', `vat = '${dong(7)}'`, d.rows[0].name);
  t.deepEqual(
    await now(),
    [[[no(31), true, 0]], [no(31), no(32)]],
    'the declaration was: all of it is out'
  );
  const three = await papers(c, 33);
  await raw('CustomsDeclaration', 'submitted = 1', three.declaration.name);
  t.deepEqual((await now())[1], [no(31), no(32), no(33)], 'never approved');

  // An approval that isn't one.
  const four = await papersOf(34);
  const others = (await now())[0] as Any[];
  t.equal(others.length, 2);
  for (const [set, why] of [
    ["signature = 'x'", 'not signed by the key it names'],
    ["approverKind = 'delegate'", 'by a Delegate'],
    ['consumedAt = NULL, consumedByKey = NULL', 'never used'],
    ["snapshot = '{}'", 'its content is gone'],
    // Of a replaced key it would count: here only the rule itself says no.
    [
      "keyId = 'earlier-key', signature = 'x', approverKind = 'delegate'",
      'by a Delegate, and nobody can check it',
    ],
    [
      "keyId = 'earlier-key', signature = 'x', consumedByKey = 'other'",
      'used by something else, and nobody can check it',
    ],
  ]) {
    const [was] = (await c.fyo.db.getAllRaw('AgentApproval', {
      fields: [
        'keyId',
        'signature',
        'approverKind',
        'consumedAt',
        'consumedByKey',
        'snapshot',
      ],
      filters: { name: four.approval },
    })) as Any[];
    await raw('AgentApproval', set, four.approval);
    t.deepEqual(
      [((await now())[0] as Any[]).length, (await now())[1]],
      [1, [no(31), no(32), no(33), no(34)]],
      why
    );
    const back = Object.entries(was)
      .map(([k, v]) => `${k} = '${String(v).replace(/'/g, "''")}'`)
      .join(', ');
    await raw('AgentApproval', back, four.approval);
    t.equal(((await now())[0] as Any[]).length, 2, 'and back');
  }
  await closeAll();
  t.end();
});

test('403: papers that a person took back stay so, whatever the file says', async (t) => {
  const c = await company(MONTHLY);
  const restore = async (table: string, name: string) =>
    (await knexOf(c.fyo)).raw(
      `UPDATE "${table}" SET cancelled = 0 WHERE name = ?`,
      [name]
    );
  const now = async () => {
    const { declarations, unapproved } = await customsRecords(c.fyo);
    return [declarations.map((d) => [d.number, d.slips.length]), unapproved];
  };
  const p = await papers(c, 41);
  const cancel = async (schema: string, name: string) => {
    const { approval } = await ask(c, schema, name, { action: 'cancel' });
    await decide(c, approval.id);
  };
  const { approval } = await ask(c, CUSTOMS_DECLARATION, p.declaration.name);
  await decide(c, approval.id);
  t.deepEqual(await now(), [[[numbered(41), 1]], []]);
  // The slip was approved with its declaration, and is cancelled by itself.
  await cancel(CUSTOMS_SLIP, p.slip.name);
  t.deepEqual(await now(), [[[numbered(41), 0]], []]);
  await restore(CUSTOMS_SLIP, p.slip.name);
  t.deepEqual(await now(), [[[numbered(41), 0]], [numbered(41)]], 'said');
  await (
    await knexOf(c.fyo)
  ).raw(`UPDATE "${CUSTOMS_SLIP}" SET cancelled = 1 WHERE name = ?`, [
    p.slip.name,
  ]);
  await cancel(CUSTOMS_DECLARATION, p.declaration.name);
  t.deepEqual(await now(), [[], []]);
  await restore(CUSTOMS_DECLARATION, p.declaration.name);
  t.deepEqual(await now(), [[], [numbered(41)]], 'the declaration as well');
  await closeAll();
  t.end();
});
