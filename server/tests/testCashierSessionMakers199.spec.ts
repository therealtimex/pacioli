/**
 * Task lp1 (issue 199, the Human's decision of 2026-12-17: "Yes, record the
 * owner too"): a cashier's till session that an approver counts and closes, or
 * asks for again, names both. Through the server, each with their own sign-in.
 *
 * - The cashier drafts the batch. An approver who counted it, or who asks, made
 *   it too: with "Require a second approver" on they can't approve it.
 * - Who counted is `closedByLogin`, and an approver's name is their sign-in's
 *   (or the owner's as set), whatever was typed as `closedBy`.
 * - The cashier asking again for a session they closed: one person again.
 * - A revoked cashier's session: another approver, or the setting off.
 * - What was asked for before the update stays as it was.
 *
 * Synthetic companies, US and Vietnam.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { RunningServer, startServer } from 'server/app';
import test, { Test } from 'tape';
import { batchSignatureValid, getBatch } from '../../agent-tools/batches';
import { companies } from '../companies';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'main-approver-token-for-session-makers-0123456789';
const AGENT = 'main-agent-token-for-session-makers-0123456789ab';
const saved = {
  approver: process.env.PACIOLI_APPROVER_TOKEN,
  agent: process.env.PACIOLI_AGENT_TOOL_TOKEN,
};
let running: RunningServer;
let seq = 0;
const key = () => `makers-199-${++seq}-abcdefgh`;

async function call(method: string, p: string, token: string, body?: Any) {
  const res = await fetch(`${running.url}${p}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, json: (await res.json()) as Any };
}
const code = (r: { json: Any }) => r.json?.error?.code ?? r.json?.code;
const till = (token: string, p: string, body: Any) =>
  call('POST', `/api/till/sessions${p}`, token, {
    idempotencyKey: key(),
    ...body,
  });
const fyo = () =>
  companies()
    .find((c) => c.id === 'main')!
    .fyo()!;

for (const c of [
  { country: 'United States', k: 1, debtors: 'Debtors', income: 'Sales' },
  { country: 'Vietnam', k: 1000, debtors: '131', income: '5111' },
]) {
  const act = { approverId: 'Owner', approverKind: 'human', reason: 'checked' };
  const settings = (s: Any) =>
    call('POST', '/api/approvals/settings', TOKEN, { ...act, ...s });
  const decide = (
    batch: string,
    approverId: string,
    decision = 'approve',
    token = TOKEN
  ) =>
    call('POST', `/api/approvals/${batch}/decide`, token, {
      ...act,
      approverId,
      decision,
    });
  const batchOf = async (id: string) =>
    (await call('GET', `/api/approvals/${id}`, TOKEN)).json.batch as Any;
  const viewOf = async (session: string, token = TOKEN) =>
    (await call('GET', `/api/view/till-sessions/${session}`, token)).json
      .session as Any;
  const makers = (b: Any) => [b.draftedBy, b.alsoMadeBy, b.countedBy];
  const refused = async (t: Test, batch: string, who: string, token = TOKEN) =>
    t.equal(
      code(await decide(batch, who, 'approve', token)),
      'SECOND_APPROVER_REQUIRED',
      `${who} can't approve it alone`
    );
  const ends = async (
    t: Test,
    session: string,
    batch: string,
    who: string,
    token = TOKEN
  ) => {
    const ok = await decide(batch, who, 'approve', token);
    t.equal(ok.status, 200, `${who} can: ${String(code(ok) ?? 'approved')}`);
    const post = await call('POST', `/api/approvals/${batch}/post`, token, {
      postedBy: who,
    });
    t.equal(
      post.status,
      200,
      `posted: ${JSON.stringify(post.json).slice(0, 120)}`
    );
    t.equal((await viewOf(session)).status, 'posted', 'the session ends');
    return batchOf(batch);
  };

  let drawer = 1;
  let people = 0;
  const cashier = async () => {
    const fullName = `Fay ${++people}`;
    const made = await call('POST', '/api/till/cashiers', TOKEN, {
      approverId: 'Owner',
      reason: 'sells',
      fullName,
    });
    const { id } = made.json.cashier;
    return {
      id,
      fullName,
      token: made.json.token as string,
      who: `cashier:${id}`,
    };
  };
  type Fay = Awaited<ReturnType<typeof cashier>>;
  /** A cashier's open session with one sale; `off`: short by one note. */
  const opened = async (off: number) => {
    const fay = await cashier();
    const o = await till(fay.token, '', {
      openingCount: [{ denomination: String(100 * c.k), count: drawer }],
    });
    const session = o.json.session.name as string;
    await till(fay.token, `/${session}/sales`, {
      customer: 'Walk-in',
      lines: [{ item: 'Service', quantity: 1, rate: String(100 * c.k) }],
      payments: [{ method: 'Cash', amount: String(100 * c.k) }],
    });
    drawer += 1 + off;
    return { session, fay };
  };
  const close = async (token: string, session: string, closedBy = 'Owner') => {
    const r = await till(token, `/${session}/close`, {
      closingCount: [{ denomination: String(100 * c.k), count: drawer }],
      cashOut: null,
      closedBy,
    });
    return r.json.batch
      ? ((await batchOf(r.json.batch.id)) as Any)
      : { refused: code(r), words: JSON.stringify(r.json) };
  };
  const audits = async (session: string) =>
    (
      (await fyo().db.getAllRaw('AuditRecord', {
        fields: ['note'],
        filters: { kind: 'TillSessionAskedAgain', targetName: session },
      })) as Any[]
    ).map((r) => JSON.parse(r.note));
  const second = (on: boolean) => settings({ requireSecondApprover: on });
  let ana = { token: '', fullName: 'Ana' };

  test(`${c.country}: setup`, async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    process.env.PACIOLI_AGENT_TOOL_TOKEN = AGENT;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pacioli-makers-'));
    running = await startServer({
      port: 0,
      dbPath: path.join(dir, 'pacioli.books.db'),
      newCompany: { companyName: 'Sample Cafe', country: c.country },
    });
    const accounts = (await fyo().db.getAllRaw('Account', {
      fields: ['name', 'accountNumber', 'rootType', 'isGroup'],
    })) as Any[];
    const account = (x: string) =>
      accounts.find(
        (a) => !a.isGroup && (a.name === x || a.accountNumber === x)
      )?.name;
    const tool = (name: string, input: Any) =>
      call('POST', `/api/agent-tools/${name}`, AGENT, {
        idempotencyKey: key(),
        agentId: 'makers-agent',
        reason: 'setup',
        ...input,
      });
    await tool('create_party', {
      name: 'Walk-in',
      role: 'Customer',
      defaultAccount: account(c.debtors),
    });
    const item = await tool('create_item', {
      name: 'Service',
      for: 'Both',
      itemType: 'Service',
      incomeAccount: account(c.income),
      expenseAccount: accounts.find(
        (a) => !a.isGroup && a.rootType === 'Expense'
      )?.name,
      tax: null,
    });
    t.equal(item.status, 200, 'ready');
    const made = await call('POST', '/api/approvals/credentials', TOKEN, {
      ...act,
      kind: 'approver',
      fullName: 'Ana',
    });
    ana = { token: made.json.token, fullName: 'Ana' };
    t.ok(ana.token, 'a second approver, with their own sign-in');
  });

  for (const [count, off] of [
    ['exact', 0],
    ['short', -1],
  ] as const) {
    test(`${c.country}, ${count}: the owner counts it`, async (t) => {
      await second(true);
      const { session, fay } = await opened(off);
      const b = await close(TOKEN, session);
      t.deepEqual(makers(b), [fay.who, 'Owner', 'Owner'], 'both are recorded');
      const s = await viewOf(session);
      t.deepEqual([s.closedBy, s.closedByLogin], ['Owner', null], 'who closed');
      t.deepEqual(await audits(session), [], 'not audited as asked again');
      await refused(t, b.id, 'Owner');
      await refused(t, b.id, ' ｏｗｎｅｒ ');
      const asked = await (async () => {
        await decide(b.id, 'Ana', 'reject', ana.token);
        return close(fay.token, session);
      })();
      t.deepEqual(
        makers(asked),
        [fay.who, 'Owner', 'Owner'],
        'the cashier asking again does not take the counter off'
      );
      t.deepEqual(
        await audits(session),
        [{ by: fay.who, makers: [fay.who, 'Owner'] }],
        'the audit record: who asked, and both'
      );
      await refused(t, asked.id, 'Owner');
      const done = await ends(t, session, asked.id, 'Ana', ana.token);
      t.equal(done.selfApproved, false, 'a second approver, not own work');
      const record = (await getBatch(fyo(), asked.id))!;
      t.ok(batchSignatureValid(TOKEN, record), 'signed');
      for (const countedBy of ['Someone', undefined])
        t.notOk(
          batchSignatureValid(TOKEN, {
            ...record,
            till: { ...record.till!, countedBy },
          }),
          `who counted is signed: ${String(countedBy)}`
        );
    });

    test(`${c.country}, ${count}: the cashier closes it; the owner asks; the cashier asks`, async (t) => {
      await second(true);
      const { session, fay } = await opened(off);
      const first = await close(fay.token, session);
      t.deepEqual(makers(first), [fay.who, undefined, undefined], 'one');
      const same = await close(fay.token, session);
      t.deepEqual(makers(same), [fay.who, undefined, undefined], 'again: one');
      const both = await close(TOKEN, session);
      t.notEqual(both.id, same.id, 'a new batch, also while one waits');
      t.deepEqual(makers(both), [fay.who, 'Owner', undefined], 'both');
      t.equal(
        (await viewOf(session)).closedByLogin,
        fay.id,
        'who closed stays'
      );
      t.notEqual(
        (await decide(same.id, 'Owner')).status,
        200,
        'not the old one'
      );
      await refused(t, both.id, 'Owner');
      await decide(both.id, 'Owner', 'reject');
      const back = await close(fay.token, session);
      t.deepEqual(makers(back), [fay.who, undefined, undefined], 'one again');
      const done = await ends(t, session, back.id, 'Owner');
      t.equal(done.selfApproved, false, 'the owner, not as own work');
      const notes = await audits(session);
      t.deepEqual(
        notes,
        [{ by: 'Owner', makers: [fay.who, 'Owner'] }],
        'the audit record names both'
      );
    });
  }

  test(`${c.country}: one counts, another asks: neither`, async (t) => {
    await second(true);
    const { session, fay } = await opened(-1);
    await close(TOKEN, session);
    const b = await close(ana.token, session, 'Someone');
    t.deepEqual(makers(b), [fay.who, 'Ana', 'Owner'], 'all three');
    await refused(t, b.id, 'Owner');
    await refused(t, b.id, 'Ana', ana.token);
    const back = await close(TOKEN, session);
    t.deepEqual(makers(back), [fay.who, 'Owner', 'Owner'], 'the owner asks');
    await ends(t, session, back.id, 'Ana', ana.token);
  });

  test(`${c.country}: the cashier's name typed as who closed`, async (t) => {
    await second(true);
    const a = await opened(-1);
    const typed = await close(ana.token, a.session, a.fay.fullName);
    t.deepEqual(
      makers(typed),
      [a.fay.who, 'Ana', 'Ana'],
      "an approver's own sign-in says who"
    );
    await refused(t, typed.id, 'Ana', ana.token);
    await settings({ ownerApproverName: 'Owner' });
    await ends(t, a.session, typed.id, 'Owner');
    const b = await opened(0);
    const own = await close(TOKEN, b.session, b.fay.fullName);
    t.deepEqual(makers(own), [b.fay.who, 'Owner', 'Owner'], "the owner's name");
    t.equal((await viewOf(b.session)).closedBy, 'Owner', 'on the session too');
    await refused(t, own.id, 'Owner');
    await ends(t, b.session, own.id, 'Ana', ana.token);
    await settings({ ownerApproverName: null });
    // With no name set, the owner's key is whoever it says, as at approval.
    const d = await opened(0);
    const free = await close(TOKEN, d.session, d.fay.fullName);
    t.deepEqual(
      makers(free),
      [d.fay.who, d.fay.fullName, d.fay.fullName],
      'an approver counted, under the name typed'
    );
    await ends(t, d.session, free.id, 'Ana', ana.token);
  });

  test(`${c.country}: a till without cashier sign-ins: an approver's own name, whatever is typed`, async (t) => {
    await second(true);
    /** The owner's session, with one sale. */
    const ownerRun = async () => {
      const o = await till(TOKEN, '', {
        openedBy: 'Dee',
        openingCount: [{ denomination: String(100 * c.k), count: drawer }],
      });
      const session = o.json.session.name as string;
      await till(TOKEN, `/${session}/sales`, {
        draftedBy: 'Dee',
        customer: 'Walk-in',
        lines: [{ item: 'Service', quantity: 1, rate: String(100 * c.k) }],
        payments: [{ method: 'Cash', amount: String(100 * c.k) }],
      });
      drawer += 1;
      return session;
    };
    const a = await ownerRun();
    const closed = await close(ana.token, a, 'Someone');
    t.deepEqual(makers(closed), ['Ana', undefined, undefined], 'she closes');
    t.equal((await viewOf(a)).closedBy, 'Ana', 'on the session too');
    await refused(t, closed.id, 'Ana', ana.token);
    const dee = await close(TOKEN, a, 'Dee');
    t.deepEqual(
      makers(dee),
      ['Ana', 'Dee', undefined],
      "the owner's shared key: the name typed"
    );
    await ends(t, a, dee.id, 'Owner');
    const b = await ownerRun();
    await settings({ ownerApproverName: 'Owner' });
    const first = await close(TOKEN, b, 'Dee');
    t.deepEqual(
      makers(first),
      ['Dee', undefined, undefined],
      "also with the owner's name set"
    );
    await settings({ ownerApproverName: null });
    const again = await close(ana.token, b, 'Dee');
    t.deepEqual(makers(again), ['Dee', 'Ana', undefined], 'she asks again');
    await refused(t, again.id, 'Ana', ana.token);
    await ends(t, b, again.id, 'Owner');
  });

  test(`${c.country}: a revoked cashier's session, one approver`, async (t) => {
    await second(true);
    const { session, fay } = await opened(-1);
    await call('POST', `/api/till/cashiers/${fay.id}/revoke`, TOKEN, {
      approverId: 'Owner',
      reason: 'left',
    });
    const b = await close(TOKEN, session);
    await refused(t, b.id, 'Owner');
    t.equal(await viewOf(session, fay.token), undefined, 'the cashier is out');
    await second(false);
    const done = await ends(t, session, b.id, 'Owner');
    t.equal(done.selfApproved, true, 'the setting off: as own work');
  });

  for (const who of ['counts', 'asks again'] as const)
    test(`${c.country}: the setting off, the owner ${who}`, async (t) => {
      await second(false);
      const { session, fay } = await opened(0);
      if (who === 'asks again') await close(fay.token, session);
      const b = await close(TOKEN, session);
      t.equal(b.alsoMadeBy, 'Owner', 'recorded');
      const done = await ends(t, session, b.id, 'Owner');
      t.equal(done.selfApproved, true, 'as own work');
    });

  for (const approved of [false, true])
    test(`${c.country}: ${
      approved ? 'approved' : 'waiting'
    } before the update`, async (t) => {
      await second(true);
      const { session, fay } = await opened(-1);
      const b = await close(TOKEN, session);
      const old = async () =>
        (
          (await fyo().db.getAllRaw('AgentApprovalBatch', {
            fields: ['till'],
            filters: { name: b.id },
          })) as Any[]
        )[0].till as string;
      const {
        alsoMadeBy: _a,
        countedBy: _c,
        ...header
      } = JSON.parse(await old());
      await fyo().db.update('AgentApprovalBatch', {
        name: b.id,
        till: JSON.stringify(header),
      });
      fyo().doc.removeFromCache('AgentApprovalBatch', b.id);
      if (!approved) {
        const again = await close(TOKEN, session);
        t.deepEqual(makers(again), [fay.who, 'Owner', 'Owner'], 'asked again');
        t.equal(await old(), JSON.stringify(header), 'the old one unchanged');
        await ends(t, session, again.id, 'Ana', ana.token);
        return;
      }
      const done = await ends(t, session, b.id, 'Owner');
      t.deepEqual(makers(done), [fay.who, undefined, undefined], 'as it was');
      t.equal(done.decision.signatureValid, true, 'its signature too');
    });

  test(`${c.country}: close the server`, async (t) => {
    await running.close();
    t.pass('closed');
  });
}

test('cleanup', (t) => {
  for (const [name, value] of [
    ['PACIOLI_APPROVER_TOKEN', saved.approver],
    ['PACIOLI_AGENT_TOOL_TOKEN', saved.agent],
  ] as const)
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  t.end();
});
