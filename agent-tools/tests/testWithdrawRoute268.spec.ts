/**
 * Issue 268, head 2: withdrawing by the approver's route, what the page is
 * offered and told, and with a passkey. Names and amounts are made up.
 */
/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-explicit-any */
import { companyCurrency } from 'models/baseModels/JournalEntry/foreignCurrency';
import { invokeAgentTool } from '../invoke';
import { leftOutNext } from '../batchRest';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { STATEMENT_MS } from '../passkeyStatements';
import { finishWithdrawal, startWithdrawal } from '../passkeyWithdrawals';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
import { refusal, rule, told, withCompany } from './rulesCompany359';
import { people } from './withdrawPeople268';

type Any = any;
const PAY = 'Payment';

const why = ({ status, json }: { status: number; json: Any }) =>
  [status, json.code, json.details?.reason].filter(Boolean).join(' ');
withCompany('268, route: who is offered it, and may', async (t, c) => {
  const { owner, an, binh, viewer } = await people(c);
  const name = await c.sale(100);
  const id = await c.ask(name);
  t.notOk((await an.read(id)).withdraw, 'nothing to withdraw while it waits');
  t.equal((await an.decide(id)).status, 200);
  const offer = async (who: typeof an) => (await who.read(id)).withdraw;
  const { opensFrom, ...offered } = await offer(an);
  t.ok(opensFrom, 'the first one in this file: testWithdrawVersion268');
  t.deepEqual(offered, {
    ...{ scope: 'own', approvedBy: 'An', passkey: false, together: false },
    documents: [{ schemaName: 'SalesInvoice', name, state: 'open' }],
  });
  t.equal((await offer(owner)).scope, 'owner', 'the owner stops anybody’s');
  t.notOk(await offer(binh), 'another approver nothing');
  t.notOk(await offer(viewer), 'a viewer nothing');
  t.match(why(await binh.withdraw(id)), /NOT_YOUR_APPROVAL/);
  t.match(why(await viewer.withdraw(id)), /^403/);
  t.match(why(await an.withdraw(id, { approverId: 'Binh' })), /VALIDATION/);
  t.match(why(await an.withdraw(id, { approverKind: 'delegate' })), /VALID/);
  const delegate = { approverKind: 'delegate', approverId: 'helper' };
  t.match(why(await owner.withdraw(id, delegate)), /NEEDS_PERSON/);
  t.match(why(await an.withdraw(id, { reason: ' ' })), /VALIDATION/);
  t.match(why(await an.withdraw(id, { then: 'later' })), /VALIDATION/);
  t.notOk((await an.read(id)).withdrawn, 'none of these did anything');

  const done = await an.withdraw(id, { approverId: undefined });
  t.equal(done.status, 200, 'the name comes from the sign-in');
  const { withdrawn, replayed } = done.json;
  t.deepEqual(
    [replayed, withdrawn.by, withdrawn.reason, withdrawn.mayDecide],
    [false, 'An', 'wrong payee', 'An']
  );
  t.ok((await an.withdraw(id)).json.replayed, 'sent twice: the same answer');
  t.equal(await c.posted(name), false);
  t.equal(
    await told(() => c.post(name)),
    'APPROVAL_PENDING',
    'it waits for the new request'
  );

  // The old request stays the page of the result; the new one says why.
  const old = await an.read(id);
  t.deepEqual(old.withdrawn, [withdrawn]);
  t.notOk(old.withdraw, 'nothing more to withdraw');
  t.equal(old.decision.approverId, 'An', 'the first decision stays');
  const next = await binh.read(withdrawn.newRequest.id);
  t.equal(next.status, 'pending');
  const [after] = next.afterWithdrawal;
  t.deepEqual(
    [after.approval, after.askedAt, after.by, after.mayDecide],
    [id, old.requestedAt, 'An', 'An']
  );
  t.match(why(await binh.decide(next.id)), /WITHDRAW/, 'not Binh');
  t.equal((await an.decide(next.id)).status, 200, 'who withdrew it may');
  await c.post(name);
  t.ok(await c.posted(name), 'and then it posts');
  t.notOk((await an.read(next.id)).withdraw, 'posted: no offer');
  t.match(why(await an.withdraw(next.id)), /TOO_LATE/);
});

withCompany('268, route: the owner stops it', async (t, c) => {
  const { owner, an } = await people(c);
  const id = await c.ask(await c.sale(120));
  await an.decide(id);
  const { json } = await owner.withdraw(id, { then: 'change' });
  const { scope, mayDecide, newRequest, documents } = json.withdrawn;
  t.deepEqual([scope, mayDecide, newRequest], ['owner', null, null]);
  t.equal(documents[0].then, 'change');
  const again = await c.ask(documents[0].name);
  t.equal((await an.read(again)).afterWithdrawal[0].mayDecide, null);
  t.match(why(await an.decide(again)), /WITHDRAW/, 'not who approved it');
  t.equal((await owner.decide(again)).status, 200);
});

withCompany('268, route: a payment asks about its money', async (t, c) => {
  const { owner } = await people(c);
  const paid = async (kind: 'Pay' | 'Receive', amount: number) => {
    const name = await c.payment(kind, amount);
    const id = await c.ask(name, PAY);
    await owner.decide(id);
    return id;
  };
  const id = await paid('Pay', 75);
  const [d] = (await owner.read(id)).withdraw.documents;
  t.deepEqual(
    [d.pays.to, d.pays.amounts],
    ['Seller', [{ amount: '75.00', currency: companyCurrency(c.fyo) }]],
    'to whom'
  );
  t.deepEqual(d.pays.from, [await c.leaf({ accountType: 'Cash' })]);
  t.match(why(await owner.withdraw(id)), /MONEY_NOT_ANSWERED/);
  t.match(why(await owner.withdraw(id, { money: 'sent' })), /MONEY_SENT/);
  t.match(
    why(await owner.withdraw(id, { money: 'sentOther' })),
    /HAS_TO_CHANGE/
  );
  const done = await owner.withdraw(id, { money: 'unknown' });
  t.equal(done.json.withdrawn.documents[0].money, 'unknown', 'it is kept');
  const { result } = (await invokeAgentTool(c.fyo, 'get_approval', {
    id,
  })) as Any;
  const [view] = (result.approval ?? result).withdrawn;
  t.equal(view.documents[0].money, 'unknown', 'the agent can remind of it');
  // Who approves the new request has to know, or it is sent a second time.
  const next = await owner.read(done.json.withdrawn.newRequest.id);
  t.deepEqual(next.afterWithdrawal[0].money, [
    { name: next.name, said: 'unknown' },
  ]);
  t.notOk(next.withdrawnNearby, 'not beside itself as another one');
  await owner.decide(next.id);
  const notSent = await owner.withdraw(next.id, { money: 'notSent' });
  const last = await owner.read(notSent.json.withdrawn.newRequest.id);
  t.deepEqual(
    last.afterWithdrawal.map((w: Any) => [w.approval, w.money]),
    [[next.id, undefined]],
    'the last withdrawal counts, and its answer'
  );

  const comesIn = await paid('Receive', 30);
  const [r] = (await owner.read(comesIn)).withdraw.documents;
  t.deepEqual([r.pays, r.receives], [undefined, true], 'no question');
  t.equal((await owner.withdraw(comesIn)).status, 200);
});

withCompany('268, route: made again under another name', async (t, c) => {
  const { owner } = await people(c);
  const pay = (amount: number) => c.payment('Pay', amount);
  const name = await pay(90);
  const id = await c.ask(name, PAY);
  await owner.decide(id);
  const said = { money: 'sentOther', then: 'change' };
  t.equal((await owner.withdraw(id, said)).status, 200);
  const of = async (draft: string) => owner.read(await c.ask(draft, PAY));

  const same = await of(await pay(90));
  t.deepEqual(
    same.afterWithdrawal.map((w: Any) => [w.approval, w.as, w.mayDecide]),
    [[id, name, null]],
    'the same total: who may decide it, and why'
  );
  const sent = [{ name, said: 'sentOther' }];
  t.deepEqual(same.afterWithdrawal[0].money, sent);
  t.notOk(same.withdrawnNearby, 'said once');
  const other = await of(await pay(9));
  t.notOk(other.afterWithdrawal, 'another total can’t be told to be it');
  t.deepEqual(
    other.withdrawnNearby.map((w: Any) => [w.approval, w.name, w.party]),
    [[id, name, 'Seller']],
    'so the page shows it, for the same payee'
  );
  t.equal(other.withdrawnNearby[0].money, 'sentOther', 'and that money left');
  // Five later ones don't push it out of sight.
  for (const amount of [21, 22, 23, 24, 25]) {
    const later = await c.ask(await pay(amount), PAY);
    await owner.decide(later);
    await owner.withdraw(later, { money: 'notSent', then: 'change' });
  }
  const { withdrawnNearby } = await of(await pay(8));
  t.deepEqual(
    [withdrawnNearby.length, withdrawnNearby[0].name],
    [5, name],
    'first of all'
  );
  const id9 = await c.ask(await pay(7), PAY);
  const { now } = Date;
  Date.now = () => now() + 31 * 86_400_000;
  try {
    t.notOk((await owner.read(id9)).withdrawnNearby, 'lately: thirty days');
  } finally {
    Date.now = now;
  }
  t.notOk((await of(await c.payment('Receive', 9))).withdrawnNearby, 'others');
});

withCompany('268, route: money in another currency', async (t, c) => {
  const { owner } = await people(c);
  const expense = await c.leaf({ rootType: 'Expense' });
  await c.fyo.singles.AccountingSettings!.setAndSync({
    exchangeLossAccount: expense,
    exchangeGainAccount: await c.leaf({ rootType: 'Income' }),
  });
  await c.tool('create_account', {
    ...{ name: 'Bank EUR', parentAccount: 'Bank Accounts' },
    ...{ isGroup: false, currency: 'EUR' },
  });
  const cash = await c.leaf({ accountType: 'Cash' });
  const entry = async (...lines: Any[]) =>
    (
      await c.tool('create_draft_journal_entry', {
        ...{ date: '2026-06-10', entryType: 'Journal Entry' },
        ...{ userRemark: 'synthetic', lines },
      })
    ).name as string;
  const asked = async (name: string) => {
    const id = await c.ask(name, 'JournalEntry');
    await owner.decide(id);
    return id;
  };
  const filled = await entry(
    { account: 'Bank EUR', foreignDebit: '100.00', exchangeRate: '30' },
    {
      ...{ account: await c.leaf({ accountType: 'Receivable' }) },
      ...{ credit: '3000.00', party: 'Buyer' },
    }
  );
  const first = await asked(filled);
  t.ok((await owner.read(first)).withdraw.documents[0].receives, 'comes in');
  await c.post(filled, 'JournalEntry');
  const seller = {
    account: await c.leaf({ accountType: 'Payable' }),
    party: 'Seller',
  };
  const pays = async (...lines: Any[]) =>
    (await owner.read(await asked(await entry(...lines)))).withdraw.documents[0]
      .pays;
  const euro = { account: 'Bank EUR', foreignCredit: '20.00' };
  const paid = await pays(
    { ...seller, debit: '600.00' },
    { ...euro, exchangeRate: '30' }
  );
  t.deepEqual(
    [paid.to, paid.amounts],
    ['Seller', [{ amount: '20.00', currency: 'EUR' }]],
    'as the bank sends it, not as the books hold it'
  );
  // The bank's fee from the till: both are named.
  const both = await pays(
    { ...seller, debit: '600.00' },
    { account: expense, debit: '5.00' },
    { ...euro, exchangeRate: '30' },
    { account: cash, credit: '5.00' }
  );
  t.deepEqual(both.amounts, [
    { amount: '20.00', currency: 'EUR' },
    { amount: '5.00', currency: companyCurrency(c.fyo) },
  ]);
});

withCompany('268, route: some of a batch', async (t, c) => {
  const { an } = await people(c);
  const names = [await c.sale(11), await c.sale(12), await c.sale(13)];
  const { id } = await c.askAll(...names);
  await an.decide(id);
  await c
    .tool('submit_document', { schemaName: 'SalesInvoice', name: names[0] })
    .catch(() => undefined);
  const states = async () =>
    (await an.read(id)).withdraw?.documents.map((d: Any) => d.state);
  const before = await states();
  t.deepEqual(before.slice(1), ['open', 'open']);
  const which = [{ schemaName: 'SalesInvoice', name: names[1] }];
  t.equal((await an.withdraw(id, { documents: which })).status, 200);
  t.deepEqual(await states(), [before[0], 'withdrawn', 'open']);
  t.equal((await an.read(id)).withdrawn.length, 1);
  // Before the rest goes too: the agent is told what this one waits for.
  const { notPosted, notPostedWords } = await c.tool('submit_batch', {
    batchId: id,
  });
  const [{ withdrawn }] = notPosted;
  t.deepEqual([withdrawn.then, withdrawn.who], ['wait', 'An or the owner']);
  t.match(notPostedWords, /the approval of \S+ was withdrawn in APA-/);
  t.match(notPostedWords, /don't ask again: APR-\d+ waits for An or the owner/);
  t.notOk(/reject/.test(notPostedWords), 'nobody rejected it');
  t.ok(await c.posted(names[2]), 'the other one posted');
  t.equal(await states(), undefined, 'nothing is left to withdraw');
  t.notOk(await c.posted(names[1]));
});

withCompany('268, route: what the agent is to do next', async (t, c) => {
  const { an } = await people(c);
  const wordsAfter = async (more: Any) => {
    const names = [await c.sale(11), await c.sale(12)];
    const { id } = await c.askAll(...names);
    await an.decide(id);
    const documents = [{ schemaName: 'SalesInvoice', name: names[0] }];
    const done = await an.withdraw(id, { documents, ...more });
    t.equal(done.status, 200);
    const { newRequest } = done.json.withdrawn;
    const { notPosted, notPostedWords } = await c.tool('submit_batch', {
      batchId: id,
    });
    const [{ withdrawn }] = notPosted;
    return { newRequest, withdrawn, words: notPostedWords as string };
  };
  const waits = await wordsAfter({ then: 'wait' });
  t.match(waits.words, /don't ask again/);
  const changes = await wordsAfter({ then: 'change' });
  t.deepEqual([changes.withdrawn.then, changes.newRequest], ['change', null]);
  t.notOk(/don't ask again/.test(changes.words), changes.words);
  t.match(changes.words, /change/i, 'the draft has to change first');
  // It couldn't be asked again at once: then the agent does, as it is.
  const words = leftOutNext([
    {
      ...{ schemaName: 'SalesInvoice', name: 'SINV-7' },
      withdrawn: { ...waits.withdrawn, newRequest: null },
    } as Any,
  ]);
  t.match(words, /Don't change SINV-7: ask for approval of it as it is/, words);
});

withCompany(
  '268, route: the money of each withdrawal is its own',
  async (t, c) => {
    const { owner } = await people(c);
    const names = [await c.payment('Pay', 11), await c.payment('Pay', 12)];
    const documents = names.map((name) => ({ schemaName: 'Payment', name }));
    const ask = async () =>
      (
        await c.tool('request_batch_approval', {
          documents,
          reason: 'the bills',
        })
      ).batch.id as string;
    const id = await ask();
    await owner.decide(id);
    // Both, and then the second one again with another answer.
    const said = (...money: string[]) => ({
      documents: money.map((m, i) => ({
        ...documents[documents.length - money.length + i],
        ...{ money: m, then: 'change' },
      })),
    });
    t.equal((await owner.withdraw(id, said('unknown', 'unknown'))).status, 200);
    const next = await ask();
    await owner.decide(next);
    t.equal((await owner.withdraw(next, said('notSent'))).status, 200);
    const { afterWithdrawal } = await owner.read(await ask());
    t.deepEqual(
      afterWithdrawal.flatMap((w: Any) => w.money ?? []),
      [{ name: names[0], said: 'unknown' }],
      'only what was last said of each'
    );
  }
);

withCompany(
  '268, route: a passkey withdraws what one approved',
  async (t, c) => {
    const { owner: key } = await people(c);
    const who = { approverCredential: 'owner', approverId: 'human-1' };
    const owner = new Person(c.fyo, who);
    const { device: phone } = await owner.first();
    await signer(c, phone).save([{ ...rule(['owner'], '100'), passkey: true }]);
    const sign = (asked: Any) =>
      phone.sign({
        challenge: Buffer.from(asked.options.challenge, 'base64url'),
        signCount: owner.counts.get(phone) ?? 0,
      });
    const by = await owner.name(phone);
    const approved = async () => {
      const name = await c.sale(500);
      const id = await c.ask(name);
      const asked = await startDecision(owner.here, { id, by, reason: 'ok' });
      await finishDecision(owner.here, asked.ceremony, sign(asked));
      return { id, name };
    };
    const start = (id: string, said: Any = {}) =>
      startWithdrawal(owner.here, {
        id,
        by,
        said: { reason: 'wrong', ...said },
      });

    const one = await approved();
    t.ok((await key.read(one.id)).withdraw.passkey, 'the page is told so');
    t.match(
      why(await key.withdraw(one.id)),
      /PASSKEY_REQUIRED/,
      'the key alone'
    );
    t.equal(
      await told(() => start(one.id, { reason: ' ' })),
      'VALIDATION_ERROR'
    );

    const asked = await start(one.id);
    const { statement } = asked;
    t.deepEqual(
      [
        statement.v,
        statement.decision,
        statement.approval,
        statement.documents,
      ],
      [
        ...['passkey-withdrawal-1', 'withdraw', one.id],
        [{ schemaName: 'SalesInvoice', name: one.name, then: 'wait' }],
      ],
      'it names the act and the document'
    );
    // A signature for something else is none for this.
    const two = await approved();
    const other = await start(two.id);
    t.match(
      await told(() =>
        finishWithdrawal(owner.here, asked.ceremony, sign(other))
      ),
      /OTHER_STATEMENT/
    );
    t.notOk((await key.read(one.id)).withdrawn, 'nothing was withdrawn');
    const once = await start(one.id);
    const signed = sign(once);
    const { withdrawal } = await finishWithdrawal(
      owner.here,
      once.ceremony,
      signed
    );
    t.equal(withdrawal.approval, one.id);
    t.ok(withdrawal.isSigned);
    t.equal(await told(() => c.post(one.name)), 'APPROVAL_PENDING');
    const [row] = await c.knex('ApproverAction').where({ name: withdrawal.id });
    t.equal(row.passkey, statement.passkey, 'its signature is kept');
    t.equal(JSON.parse(row.passkeyStatement).approval, one.id);
    t.match(JSON.parse(row.detail).passkeyStatement, /^[0-9a-f]{64}$/);
    t.equal(
      (await refusal(() => finishWithdrawal(owner.here, once.ceremony, signed)))
        .details?.reason,
      'CEREMONY_ENDED',
      'a signature counts once'
    );
    t.match(
      await told(() => start(one.id)),
      /ALREADY_WITHDRAWN/,
      'and the device isn’t asked to sign it again'
    );

    // It posts while the device takes its time: nothing is withdrawn.
    const late = await start(two.id);
    await c.post(two.name);
    t.match(
      await told(() => finishWithdrawal(owner.here, late.ceremony, sign(late))),
      /TOO_LATE/
    );
    t.notOk((await key.read(two.id)).withdrawn);
    t.ok(STATEMENT_MS > 0);
  }
);

// Three rows that 74ded1b8 found without a spec at head 1.
withCompany('268, route: withdrawn, approved, withdrawn', async (t, c) => {
  const { an } = await people(c);
  const name = await c.sale(31);
  let id = await c.ask(name);
  for (const time of [1, 2, 3]) {
    await an.decide(id);
    const { status, json } = await an.withdraw(id);
    t.deepEqual([status, json.replayed], [200, false], `time ${time}`);
    t.ok((await an.withdraw(id)).json.replayed, 'and the same call again');
    id = json.withdrawn.newRequest.id;
  }
  await told(() => c.post(name));
  t.notOk(await c.posted(name));
});

withCompany('268, route: a repeat that names more', async (t, c) => {
  const { an } = await people(c);
  const sales = [await c.sale(21), await c.sale(22), await c.sale(23)];
  const { id } = await c.askAll(sales[0], sales[1]);
  await an.decide(id);
  await an.decide(await c.ask(sales[2]));
  const naming = (...names: string[]) => ({
    documents: names.map((name) => ({ schemaName: 'SalesInvoice', name })),
  });
  t.equal((await an.withdraw(id, naming(sales[0]))).status, 200);
  t.match(
    why(await an.withdraw(id, naming(sales[0], sales[2]))),
    /VALIDATION_ERROR/,
    'never "withdrawn" for a sale of another approval'
  );
  await c.post(sales[2]);
  t.ok(await c.posted(sales[2]), 'that one still posts');
});

withCompany('268, route: the owner took one, An the rest', async (t, c) => {
  const { an, owner } = await people(c);
  const [a, b] = [await c.sale(41), await c.sale(42)];
  const { id } = await c.askAll(a, b);
  await an.decide(id);
  const documents = [{ schemaName: 'SalesInvoice', name: a }];
  await owner.withdraw(id, { documents, then: 'change' });
  const { json } = await an.withdraw(id);
  t.deepEqual(
    json.withdrawn.documents.map((d: Any) => d.name),
    [b]
  );
  const again = await an.withdraw(id);
  t.deepEqual([again.status, again.json.replayed], [200, true]);
});

withCompany('268, route: a request from before it', async (t, c) => {
  const { an, owner } = await people(c);
  const [a, b] = [await c.sale(51), await c.sale(52)];
  const { id: batch } = await c.askAll(a, b);
  const alone = await c.ask(a).catch(() => null);
  if (!alone) return t.fail('it can be asked for alone as well');
  await an.decide(alone);
  t.equal((await an.withdraw(alone)).status, 200);
  const old = await owner.read(batch);
  t.notOk(old.afterWithdrawal, 'it isn’t one that came after');
  await owner.decide(batch);
  await told(() => c.tool('submit_batch', { batchId: batch }));
  t.notOk(await c.posted(a), 'and a yes to it posts nothing of that');
});

withCompany('268, route: an entry of a batch, withdrawn', async (t, c) => {
  const { an } = await people(c);
  const cash = await c.leaf({ accountType: 'Cash' });
  const expense = await c.leaf({ rootType: 'Expense' });
  const made = async (amount: number) =>
    c.journal([cash, amount, 0], [expense, 0, amount]);
  const [a, b] = [await made(61), await made(62)];
  const alone = await c.ask(a, 'JournalEntry');
  await an.decide(alone);
  const { batch } = await c.tool('request_batch_approval', {
    documents: [a, b].map((name) => ({ schemaName: 'JournalEntry', name })),
    reason: 'the close',
  });
  await an.decide(batch.id);
  t.equal((await an.withdraw(alone)).status, 200);
  const e = await refusal(() => c.tool('submit_batch', { batchId: batch.id }));
  t.equal(e.code, 'APPROVAL_WITHDRAWN', 'not that somebody rejected it');
  t.match(String(e.details?.withdrawal), /^APA-/);
  t.notOk(await c.posted(b, 'JournalEntry'), 'they post together');
  // One of them posts by itself: the rest can’t be withdrawn as a whole.
  const [x, y] = [await made(71), await made(72)];
  const { batch: close } = await c.tool('request_batch_approval', {
    documents: [x, y].map((name) => ({ schemaName: 'JournalEntry', name })),
    reason: 'the close',
  });
  const one = await c.ask(x, 'JournalEntry');
  await an.decide(close.id);
  await an.decide(one);
  t.ok((await an.read(close.id)).withdraw.together);
  await c.post(x, 'JournalEntry');
  t.notOk((await an.read(close.id)).withdraw, 'a part of it posted');
  t.match(why(await an.withdraw(close.id)), /TOO_LATE/);
});
