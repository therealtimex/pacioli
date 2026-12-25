/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-explicit-any */
/**
 * Issue 360: what stays shut, and what still counts, once the approver key is
 * replaced or the company file is moved. A passkey is proved by passkeys,
 * never by the approver key; and what it signs names the company's folder and
 * name only as a record. All names are made up.
 */
import { confirmRules } from '../../server/credentials';
import { passkeyMode, rulesToConfirm, SignedOnDevice } from '../approvalRules';
import { finishDecision, startDecision } from '../passkeyDecisions';
import { readPasskeys } from '../passkeys';
import { Device } from './passkeyDevice360';
import { Company, is, Person, told } from './passkeyPerson360';
import { ACT, signer } from './passkeyRules360';
import {
  rule,
  told as refusedWith,
  TOKEN,
  withCompany,
} from './rulesCompany359';

const WHO = { approverCredential: 'owner', approverId: 'human-1' };

/** The owner's passkey, its code, and a rule above 100 that asks for it. */
async function setUp(c: Company) {
  const owner = new Person(c.fyo, WHO);
  const { device: phone, code } = await owner.first();
  const { save, signed } = signer(c, phone);
  await save([{ ...rule(['owner'], '100'), passkey: true }]);
  return { owner, phone, code, signed };
}
async function approve(owner: Person, device: Device, id: string) {
  const by = await owner.name(device);
  const asked = await startDecision(owner.here, { id, by, reason: 'checked' });
  const challenge = Buffer.from(asked.options.challenge, 'base64url');
  await finishDecision(owner.here, asked.ceremony, device.sign({ challenge }));
}

withCompany('360: the approver key replaced', async (t, c) => {
  const { owner, phone, code, signed } = await setUp(c);
  const [waits, other] = [await c.sale(5000), await c.sale(6000)];
  await approve(owner, phone, await c.ask(waits));
  try {
    process.env.PACIOLI_APPROVER_TOKEN = 'another-approver-key-synthetic-360';

    // With the new key alone, nothing.
    t.equal(await passkeyMode(c.fyo), true);
    t.equal(
      await told(() => owner.start({ kind: 'first', deviceName: 'Other' })),
      'PASSKEYS_EXIST',
      'no first passkey once more'
    );
    t.equal(
      await refusedWith(() => c.rules()),
      'APPROVAL_RULES_UNVERIFIED unsigned'
    );
    const confirm = async (passkey?: SignedOnDevice) => {
      const { offered, seen } = (await rulesToConfirm(c.fyo))!;
      const { version, hash } = offered[0];
      const choice = { version, hash };
      return confirmRules(c.fyo, { choice, seen, ...ACT, passkey });
    };
    t.equal(await refusedWith(() => confirm()), 'PASSKEY_REQUIRED NO_PASSKEY');
    t.notEqual(await refusedWith(() => c.post(waits)), 'accepted');
    t.notOk(await c.posted(waits), 'approved with the key before');

    // The passkey says which rules apply, and approves again.
    await signed(confirm);
    t.notEqual(await refusedWith(() => c.post(waits)), 'accepted');
    t.notOk(await c.posted(waits), 'it is asked for again');
    await approve(owner, phone, await c.ask(waits));
    await c.post(waits);
    t.ok(await c.posted(waits), 'with today’s key and the passkey');

    // And the code from before lets a new phone in.
    const fresh = new Device();
    const deviceName = 'New phone';
    const make = await owner.start({
      kind: 'recover',
      deviceName,
      typed: code,
    });
    is(await owner.make(make, fresh), 'done');
    await approve(owner, fresh, await c.ask(other));
    await c.post(other);
    t.ok(await c.posted(other), 'which approves too');
  } finally {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
  }
});

withCompany('360: the company file in another folder', async (t, c) => {
  const { owner, phone, code } = await setUp(c);
  const [waits, other] = [await c.sale(5000), await c.sale(6000)];
  await approve(owner, phone, await c.ask(waits));
  const { id } = await readPasskeys(c.fyo);

  // There it has another id, and by now another name.
  const there = new Person(c.fyo, WHO);
  there.here.company = { id: 'hoa-sen-2', name: 'Hoa Sen (moved)' };
  await c.post(waits);
  t.ok(await c.posted(waits), 'what was approved before the move');
  const fresh = new Device();
  const deviceName = 'New phone';
  const make = await there.start({ kind: 'recover', deviceName, typed: code });
  is(await there.make(make, fresh), 'done');
  t.equal((await readPasskeys(c.fyo)).id, id, 'the same passkeys');
  await approve(there, phone, await c.ask(other));
  await c.post(other);
  t.ok(await c.posted(other), 'the passkey from before');
  const last = await c.sale(7000);
  await approve(there, fresh, await c.ask(last));
  await c.post(last);
  t.ok(await c.posted(last), 'and the one that the code let in');
});
