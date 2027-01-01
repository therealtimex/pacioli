/**
 * v0.4.100: an approval that a later rejection took back doesn't stand, so
 * its page doesn't say "The approval still stands", though Pacioli refused to
 * post under it before and `effectiveStatus` stays `approved`. Real answers of
 * a made-up company, shown on the real pages.
 */
import path from 'path';
import { describeBatch, getBatch } from '../../agent-tools/batches';
import {
  Company,
  refusal,
  withCompany,
} from '../../agent-tools/tests/rulesCompany359';
import * as agentAccess from '../src/lib/agentAccess';
import * as download from '../src/lib/download';
import * as focusHeading from '../src/lib/focusHeading';
import { session } from '../src/lib/session';
import { mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const src = path.resolve(__dirname, '../src');
const SALE = 'SalesInvoice';
const STANDS = 'The approval still stands';
const isBatch = (id: string) => id.startsWith('APB');

/** What the server answers about it, as JSON. */
async function answer(c: Company, id: string): Promise<Any> {
  const view = isBatch(id)
    ? {
        ...(await describeBatch(c.fyo, (await getBatch(c.fyo, id))!, {
          items: true,
          snapshots: true,
          checkCurrent: true,
        })),
        kind: 'batch',
      }
    : { ...((await c.view(id)) as Any), kind: 'single' };
  return JSON.parse(JSON.stringify(view));
}

/** The page of it: its whole text, the notice, and what took it back. */
async function read(c: Company, id: string) {
  Object.assign(session, { role: 'approver', name: 'Lan Sample', lang: 'en' });
  const view = await answer(c, id);
  const api = {
    getApproval: () => Promise.resolve({ approval: view }),
    getBatch: () => Promise.resolve({ batch: view }),
    getBatchItems: () => Promise.resolve({ batch: view }),
    listInbox: () => Promise.resolve({ requests: [], waitingCount: 0 }),
    approvalSettings: () =>
      Promise.resolve({ settings: { requireSecondApprover: false } }),
    view: () => Promise.resolve({ rows: [], actions: [] }),
    waitingCount: () => Promise.resolve(0),
  };
  const page = await mountPage(
    path.join(src, `pages/${isBatch(id) ? 'Batch' : 'Approval'}Detail.vue`),
    {
      route: isBatch(id) ? `/b/${id}` : `/a/${id}`,
      props: { id },
      mocks: {
        'lib/useApi': {
          api,
          token: () => 'synthetic-token',
          handleError: (e: unknown) => String(e),
        },
        'lib/build': { checkBuild: () => Promise.resolve(false) },
        'lib/download': { ...download },
        'lib/focusHeading': {
          ...focusHeading,
          focusAfter: () => Promise.resolve(true),
        },
        'lib/agentAccess': { ...agentAccess },
      },
    }
  );
  await settle(12);
  const flat = (s: string) => s.replace(/\s+/g, ' ').trim();
  const said = (name: string) => page.byTest(name).map((n) => flat(textOf(n)));
  const out = {
    status: view.effectiveStatus as string,
    refusals: (view.submitRefusals as unknown[]).length,
    whole: flat(textOf(page.root)),
    notice: said('refused-last'),
    takenBack: [...said('cancel-overruled'), ...said('batch-taken-back')],
  };
  page.unmount();
  return out;
}

type How = 'alone' | 'batch of one' | 'batch of two';
const ask = async (c: Company, name: string, how: How) =>
  how === 'alone'
    ? c.ask(name)
    : ((
        await c.askAll(
          ...(how === 'batch of two' ? [name, await c.sale(40)] : [name])
        )
      ).id as string);
const decide = (c: Company, id: string, decision: 'approve' | 'reject') =>
  isBatch(id)
    ? c.decideAll(id, 'owner', decision)
    : c.decide(id, 'owner', decision);
const post = (c: Company, id: string, name: string) =>
  refusal(() =>
    isBatch(id)
      ? c.tool('submit_batch', { batchId: id })
      : c.tool('submit_document', { schemaName: SALE, name })
  );

for (const [yes, no] of [
  ['alone', 'batch of one'],
  ['alone', 'batch of two'],
  ['batch of one', 'alone'],
  ['batch of two', 'alone'],
  ['batch of two', 'batch of one'],
] as [How, How][])
  withCompany(
    `383: approved ${yes}, refused, then rejected ${no}: it doesn't say that it stands`,
    async (t, c) => {
      const was = { ...session };
      try {
        const name = await c.sale(900);
        const id = await ask(c, name, yes);
        await decide(c, id, 'approve');
        const sale = (await c.fyo.doc.getDoc(SALE, name)) as Any;
        const account = await c.fyo.doc.getDoc(
          'Account',
          String(sale.items[0].account)
        );
        await account.setAndSync('disabled', true);
        await post(c, id, name);
        await account.setAndSync('disabled', false);
        const before = await read(c, id);
        t.ok(
          before.notice.length === 1 && before.notice[0].includes(STANDS),
          `it stands, and the page says so: ${before.notice.join(' ')}`
        );

        await new Promise((done) => setTimeout(done, 5));
        const later = await ask(c, name, no);
        await decide(c, later, 'reject');
        for (const when of ['rejected', 'rejected, and tried again']) {
          if (when !== 'rejected') {
            await post(c, id, name);
            t.notOk(await c.posted(name), 'nothing posts');
          }
          const now = await read(c, id);
          t.deepEqual(
            [now.notice, now.whole.includes(STANDS), now.refusals],
            [[], false, 1],
            `${when}: no such notice, though a refusal is on record (${now.status})`
          );
          t.ok(
            now.takenBack.some((s) => s.includes(later)),
            `${when}: the page names ${later}: ${now.takenBack.join(' ')}`
          );
        }
      } finally {
        Object.assign(session, was);
      }
    }
  );
