/**
 * Issue 215: what a request says when one of its documents can't post any
 * more, and that Approve isn't offered then. Synthetic data.
 */
import path from 'path';
import test from 'tape';
import { blockersLeft, stopReasons } from '../src/lib/approvalStop';
import { translate } from '../src/lib/i18n';
import { session } from '../src/lib/session';
import {
  approvalApproveBlockers,
  batchApproveBlockers,
  cantPostWarning,
  changedOnlyAsCantPost,
  postsBefore,
} from '../src/lib/view';
import type { Approval, Batch } from '../src/lib/view';
import { renderSfc } from './sfc';

const file = path.resolve(__dirname, '../src/components/CantPostNow.vue');
const WHY = 'PREC-1001 has 2 of Tea left to return';
const items = [
  { schemaName: 'PurchaseReceipt', name: 'PREC-1002', message: WHY },
];
const PENDING = { status: 'pending', effectiveStatus: 'pending' };
const APPROVED = { status: 'approved', effectiveStatus: 'approved' };
const html = (props: Record<string, unknown>) => renderSfc(file, props);
const said = async (props: Record<string, unknown>) =>
  (await html(props))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

test('issue 215: the reason and the way out, in each language', async (t) => {
  const was = session.lang;
  try {
    for (const lang of ['en', 'vi', 'pl'] as const) {
      session.lang = lang;
      for (const [props, key] of [
        [{ record: PENDING }, 'pendingSingle'],
        [{ record: PENDING, batch: true }, 'pendingBatch'],
        [{ record: PENDING, batch: true, till: true }, 'pendingTill'],
        [{ record: APPROVED }, 'approvedSingle'],
        [{ record: APPROVED, batch: true }, 'approvedBatch'],
        [{ record: APPROVED, batch: true, till: true }, 'approvedTill'],
      ] as const) {
        const text = await said({ ...props, items });
        t.ok(
          text.includes(WHY) &&
            text.includes('PREC-1002') &&
            text.includes(translate(lang, `cantPost.${key}`)) &&
            !text.includes('cantPost.'),
          `${lang} ${key}: ${text}`
        );
      }
    }
  } finally {
    session.lang = was;
  }
  t.match(
    await said({
      record: PENDING,
      items: [{ ...items[0], returnAgainst: 'PREC-1001' }],
    }),
    /Purchase return PREC-1002/,
    'a return is named a return'
  );
  t.match(
    await said({ record: PENDING, items }),
    /Purchase receipt PREC-1002/,
    'a receipt a receipt'
  );
  t.match(
    await html({ record: PENDING, items }),
    /<span lang="en"[^>]*>PREC-1001 has/,
    'the server’s words are marked as English'
  );
});

test('issue 215: an approved batch says what posts before it stops', async (t) => {
  const before = (n: number, record = APPROVED) =>
    said({ record, items, batch: true, before: n });
  t.match(await before(3), /still post before it: 3\. Posting stops there/);
  t.match(await before(0), /No document posts before it/);
  t.doesNotMatch(
    await before(3, PENDING),
    /before it/,
    'nothing posts while it waits'
  );
  const item = (name: string, posted = false) => ({
    schemaName: 'PurchaseReceipt',
    name,
    posted: posted ? { at: 'x' } : null,
  });
  const batch = {
    items: [
      item('A', true),
      item('B'),
      item('C'),
      item('PREC-1002'),
      item('D'),
    ],
    cantPost: items,
  } as unknown as Batch;
  t.equal(postsBefore(batch), 2, 'those posted already are not counted');
  t.equal(postsBefore({ items: batch.items }), 0, 'nothing to count');
});

test('issue 215: Approve is withheld while it waits, and only then', (t) => {
  const approval = (o: object) =>
    approvalApproveBlockers({
      snapshot: {},
      current: true,
      cantPost: items,
      ...o,
    } as unknown as Approval);
  const batch = (o: object) =>
    batchApproveBlockers({
      integrity: { ok: true },
      items: [],
      cantPost: items,
      ...o,
    } as unknown as Batch);
  t.deepEqual(approval(PENDING), ['block.cantPost']);
  t.deepEqual(batch(PENDING), ['block.cantPost']);
  t.deepEqual(approval({ ...PENDING, cantPost: undefined }), []);
  t.deepEqual(batch({ ...PENDING, cantPost: undefined }), []);
  t.deepEqual(approval(APPROVED), [], 'decided: nothing to withhold');
  t.deepEqual(stopReasons({ cantPost: true, postsToDisabled: true }), [
    'cantPost',
    'postsToDisabled',
  ]);
  t.deepEqual(
    blockersLeft(['block.cantPost'], { cantPost: true }),
    [],
    'said once'
  );
  t.ok(
    cantPostWarning(
      { status: 'approved', effectiveStatus: 'stale' },
      items,
      'Single'
    ),
    'approved, its cost moved with the goods: said'
  );
  t.ok(
    changedOnlyAsCantPost(
      [{ schemaName: 'PurchaseReceipt', name: 'PREC-1002' }],
      items
    ),
    'changed only as it cannot post: one reason'
  );
  t.notOk(
    changedOnlyAsCantPost(
      [
        { schemaName: 'PurchaseReceipt', name: 'PREC-1002' },
        { schemaName: 'Shipment', name: 'SHPM-1' },
      ],
      items
    ),
    'another changed: both'
  );
  t.notOk(changedOnlyAsCantPost([], items), 'nothing changed: nothing');
  for (const record of [
    { status: 'rejected', effectiveStatus: 'rejected' },
    { status: 'approved', effectiveStatus: 'posted' },
    { status: 'approved', effectiveStatus: 'lapsed' },
    { status: 'pending', effectiveStatus: 'superseded' },
  ])
    t.equal(
      cantPostWarning(record, items, 'Batch'),
      null,
      `${record.effectiveStatus}: nothing`
    );
  t.end();
});
