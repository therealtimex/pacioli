/**
 * Issue 414 (the lead's condition): the end of a browser lets go of a draft
 * that was approved in it no further than the revoke of a named approver's
 * sign-in does. A key replaced since, before or after, and an older Pacioli that
 * dropped what the decision was made with, for a single approval and a batch.
 * The till's own drafts, which more is kept locked of: testTillApprovedReturn179
 * and testTillReturnsWithinSale192. Synthetic.
 */
import { revokeCredential } from '../../server/credentials';
import { decideApproval } from '../approvals';
import { decideBatch } from '../batches';
import { discardCovers } from '../lapse';
import { NO_PASSKEY_COLUMNS } from '../passkeyDecision';
import { ownerBrowser } from './ownerBrowser414';
import { Company, OWNER, TOKEN, withCompany } from './rulesCompany359';

const NEW = `${TOKEN}-new`;
const use = (key: string) => {
  process.env.PACIOLI_APPROVER_TOKEN = key;
};
type Step = 'end' | 'replace' | 'drop';

/** What was approved this way, and what the owner or an older Pacioli does. */
async function approvedBy(c: Company, who: 'Lan' | 'a browser') {
  const { fyo, knex, lan } = c;
  if (who === 'Lan')
    return {
      single: (id: string) => c.decide(id, lan),
      batch: (id: string) => c.decideAll(id, lan),
      end: () => revokeCredential(fyo, lan, c.who),
      // Before issue 365 a sign-in had no signature.
      drop: () =>
        knex('ApproverCredential')
          .where({ name: lan })
          .update({ keyId: null, signature: null }),
    };
  const { id: device, end, drop } = await ownerBrowser(fyo, TOKEN);
  const input = { ...OWNER, decision: 'approve' as const, reason: 'checked' };
  const more = [TOKEN, 'owner', NO_PASSKEY_COLUMNS, device] as const;
  return {
    single: (id: string) => decideApproval(fyo, id, input, ...more),
    batch: (id: string) => decideBatch(fyo, id, input, ...more),
    end,
    drop,
  };
}

/**
 * What happened since, and whether the draft can go then: after a revoke, and
 * after the browser's end where that is tighter.
 */
const CASES: [string, Step[], boolean, boolean?][] = [
  ['nothing happened', [], false],
  ['the key replaced', ['replace'], false],
  ['ended', ['end'], true],
  ['ended, then the key replaced', ['end', 'replace'], true],
  ['the key replaced, then ended', ['replace', 'end'], true],
  ['dropped', ['drop'], false],
  ['dropped, then ended', ['drop', 'end'], true],
  ['dropped, then the key replaced', ['drop', 'replace'], false],
  // With a new key nobody can tell any more which browser it was.
  ['dropped, the key replaced, ended', ['drop', 'replace', 'end'], true, false],
  ['dropped, ended, the key replaced', ['drop', 'end', 'replace'], true],
];
for (const [what, steps, revoked, ended = revoked] of CASES)
  withCompany(`414: what holds a draft: ${what}`, async (t, c) => {
    const seen: Record<string, unknown> = {};
    for (const who of ['Lan', 'a browser'] as const) {
      use(TOKEN);
      const by = await approvedBy(c, who);
      const [one, two] = [await c.sale(100), await c.sale(200)];
      await by.single(await c.ask(one));
      await by.batch((await c.askAll(two)).id as string);
      for (const step of steps)
        if (step === 'replace') use(NEW);
        else if (step === 'end') await by.end();
        else await by.drop();
      const free = async (name: string) => {
        const held = await discardCovers(c.fyo, 'SalesInvoice', name);
        t.deepEqual(held.lapsing, [], `${who}: nothing lapses by a discard`);
        return !held.approvals.length && !held.batches.length;
      };
      seen[who] = { single: await free(one), batch: await free(two) };
      if (steps.length)
        for (const name of [one, two]) {
          await c.post(name).catch(() => null);
          t.notOk(await c.posted(name), `${who}: it posts nothing`);
        }
    }
    use(TOKEN);
    t.deepEqual(seen.Lan, { single: revoked, batch: revoked }, 'a person');
    t.deepEqual(seen['a browser'], { single: ended, batch: ended }, what);
    t.ok(revoked || !ended, 'the browser is never more open');
  });
