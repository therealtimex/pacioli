/**
 * Issue 310: an approval that a passkey signs carries the answers its page
 * showed, as any other. If that can't be kept, the approval is taken all the
 * same, and posting asks. Synthetic; nobody was written to.
 */
import test from 'tape';
import { messageName, writeMessage } from '../asking/messages';
import { AskReply, replyName, writeReply } from '../asking/replies';
import { getApproval } from '../approvals';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { ensureRedactionKey } from '../secretInputs';
import { Person } from './passkeyPerson360';
import { signer } from './passkeyRules360';
import { rule, told, withCompany } from './rulesCompany359';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Company = Parameters<Parameters<typeof withCompany>[1]>[1];
const AT = '2026-03-02T03:00:00.000Z';
const WORDS = 'Đúng rồi, hãy duyệt đi (mẫu)';

/** A question about it, sent and answered. */
async function answered({ fyo }: Company, name: string, number: number) {
  const key = await ensureRedactionKey(fyo);
  const question = `question-${number}`;
  await fyo.doc
    .getNewDoc(
      'AskQuestion',
      {
        ...{ name: question, person: 'ASK-1', referenceType: 'SalesInvoice' },
        ...{ referenceName: name, sentence: 'Khoản này là gì?' },
        ...{ state: 'asked', message: messageName(number) },
        ...{ askedAt: AT, askedBy: 'sample-agent' },
      },
      false
    )
    .sync();
  await writeMessage(fyo, key, {
    ...{ name: messageName(number), messageNumber: number, person: 'ASK-1' },
    ...{
      channel: 'zalo',
      messageText: 'Xin chào (mẫu)',
      questions: [question],
    },
    ...{ addressMark: 'mark', addressEnd: '4567', kind: 'first' },
    ...{ remindsOf: null, givenOutAt: AT, goodUntil: AT, givenOutTo: 'agent' },
    ...{ outcome: 'sent', outcomeAt: AT, outcomeBy: 'agent' },
    noReminder: false,
  } as Any);
  const reply: AskReply = {
    ...{ name: replyName(number), replyNumber: number, person: 'ASK-1' },
    ...{ message: messageName(number), channel: 'zalo', replyText: WORDS },
    ...{ replyDay: '2026-03-02', recordedAt: AT, recordedBy: 'sample-agent' },
    ...{ fromApproved: true, fromAddress: '', fromEnd: '4567' },
    ...{ state: 'tied', why: null, seenIn: [], onlyOwner: false },
    ...{ readAt: null, tiedAt: null, files: [] },
  };
  await writeReply(fyo, key, reply);
}

withCompany('310 passkey: what the approval’s page showed', async (t, c) => {
  const owner = new Person(c.fyo, {
    approverCredential: 'owner',
    approverId: 'human-1',
  });
  const { device: phone } = await owner.first();
  const { save } = signer(c, phone);
  await save([{ ...rule(['owner'], '100'), passkey: true }]);
  const approve = async (id: string, shown?: number[]) => {
    const asked = await startDecision(owner.here, {
      ...{ id, by: await owner.name(phone), reason: 'checked' },
    });
    const signed = phone.sign({
      challenge: Buffer.from(asked.options.challenge, 'base64url'),
      signCount: owner.counts.get(phone) ?? 0,
    });
    return finishDecision(owner.here, asked.ceremony, signed, shown);
  };
  const seenIn = async (n: number) => {
    const [row] = await c.fyo.db.getAllRaw('AskReply', {
      ...{ fields: ['seenIn'], filters: { name: replyName(n) } },
    });
    return JSON.parse(String(row.seenIn)) as unknown;
  };
  const status = async (id: string) => (await getApproval(c.fyo, id))?.status;
  const asked = async (n: number) => {
    const name = await c.sale(500);
    await answered(c, name, n);
    return { name, id: (await c.request(name)).approval.id as string };
  };

  const one = await asked(1);
  t.equal(
    await told(() => approve(one.id, [])),
    'CONFLICT ANSWERS_NOT_SHOWN',
    'one came while the page was open'
  );
  t.equal(await status(one.id), 'pending', 'nothing decided');
  await approve(one.id, [1]);
  t.deepEqual(await seenIn(1), [
    {
      ...{ approval: one.id, by: 'owner', message: 'message-1' },
      about: [`SalesInvoice ${one.name}`],
    },
  ]);
  await c.post(one.name);
  t.ok(await c.posted(one.name), 'and it posts at once');

  const two = await asked(2);
  await approve(two.id);
  t.equal(
    await told(() => c.post(two.name)),
    'ANSWER_SINCE_APPROVAL',
    'a page that shows none says so: posting asks'
  );

  const three = await asked(3);
  const it = c.fyo.db as Any;
  const real = it.update.bind(it);
  const { error } = console;
  const said: string[] = [];
  it.update = (table: string, ...rest: Any[]) =>
    table === 'AskReply'
      ? Promise.reject(Object.assign(new Error(WORDS), { code: 'SQLITE_FULL' }))
      : real(table, ...rest);
  console.error = (...words: Any[]) => void said.push(words.join(' '));
  const done = await approve(three.id, [3]).finally(() => {
    delete it.update;
    console.error = error;
  });
  t.equal(done.status, 'approved', 'taken, and said so');
  t.equal(await status(three.id), 'approved', 'and kept');
  t.deepEqual(await seenIn(3), []);
  t.match(said.join(), /is decided.*SQLITE_FULL/);
  t.notOk(said.join().includes(WORDS), 'without its words');
  t.equal(await told(() => c.post(three.name)), 'ANSWER_SINCE_APPROVAL');
});

test('310 passkey: end', (t) => t.end());
