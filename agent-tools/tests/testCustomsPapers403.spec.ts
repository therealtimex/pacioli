/**
 * Issue 403: what an approval of customs papers signs. The hashes here never
 * change: every later version works them out again to count the record.
 */
import { contentHashOf } from 'models/posting/postingContent';
import {
  papersContent,
  PapersRead,
  signedHas,
} from 'models/regionalModels/vn/customsPapers';
import test from 'tape';

const slip = (slipNo: string, more = {}) => ({
  ...{ name: `s-${slipNo}`, slipNo, date: '2026-09-05', vat: '16500000' },
  ...{ duty: '', otherTaxes: null, paidBy: 'JV-1002', ...more },
});
const papers: PapersRead = {
  schemaName: 'CustomsDeclaration',
  record: {
    ...{ name: '101', declarationNo: '107000000001', party: 'NCC' },
    ...{ date: '2026-08-28T00:00:00.000', submitted: 0, created: 'x' },
  },
  goods: [
    { idx: 1, goods: 'Máy B', customsValue: '30000000', vat: '3300000' },
    {
      ...{ idx: 0, goods: 'Máy A', customsValue: '300000000', duty: '0' },
      ...{ vat: '29700000', bill: 'PINV-1', billLine: 'r1' },
      ...{ billShare: '12000.5' },
    },
  ],
  booking: { name: '7', declaration: '101', entry: 'JV-1001' },
  slips: [slip('S2'), slip('S1')],
};
const later: PapersRead = {
  schemaName: 'CustomsSlip',
  record: { ...slip('S3'), name: '9', declaration: '101' },
  declaration: papers.record,
};
const booking: PapersRead = {
  schemaName: 'CustomsBooking',
  record: { name: '8', declaration: '101', entry: 'JV-1009' },
  declaration: papers.record,
};

test('403: the same papers have the same hash in every version', (t) => {
  const hash = (p: PapersRead) =>
    contentHashOf({ action: 'confirm', document: papersContent(p) as object });
  t.deepEqual([papers, later, booking].map(hash), [
    '221c9065871312cf8432d1321ca68933f8a8c90e5b1eec0ea3a1b4d119494d3a',
    '0a44d429e5bef47d89ed3bd9d89ce9d40c713e2edc07bf088dc68689aae3eecd',
    'c155fab043aae8676936567a6f5be1cc29c14c84ae7a6e4b02a78e743fd4d3b4',
  ]);
  t.equal(
    hash({
      ...papers,
      goods: [...(papers.goods ?? [])].reverse(),
      slips: [...(papers.slips ?? [])].reverse(),
    }),
    hash(papers),
    'in whatever order the file gives them'
  );
  t.equal(papersContent(papers, 2), null, 'of a later Pacioli');
  t.end();
});

test('403: what of the papers an approval has', (t) => {
  const signed = papersContent(papers);
  const [S1] = (papers.slips ?? []).filter((s) => s.slipNo === 'S1');
  const has = (what: Parameters<typeof signedHas>[1], p: Partial<PapersRead>) =>
    signedHas(signed, what, { ...papers, ...p });
  t.ok(has('record', {}), 'the declaration');
  t.ok(has('booking', {}), 'its entry');
  t.ok(has('slip', { slips: [S1] }), 'one slip, also if the other is gone');
  t.notOk(has('slip', { slips: [{ ...S1, vat: '16500001' }] }), 'other VAT');
  t.notOk(has('slip', { slips: [{ ...S1, date: '2026-10-05' }] }), 'other day');
  t.notOk(has('slip', { slips: [slip('S3')] }), 'a slip that came later');
  t.notOk(has('booking', { booking: booking.record }), 'another entry');
  t.notOk(has('booking', { booking: null }));
  const other = { ...papers.record, party: 'NCC 2' };
  t.notOk(has('record', { record: other }), 'another supplier');
  t.notOk(has('record', { goods: papers.goods?.slice(1) }), 'fewer goods');
  t.ok(signedHas(papersContent(later), 'record', later), 'a later slip');
  t.notOk(
    signedHas(papersContent(later), 'record', {
      ...later,
      declaration: { ...papers.record, declarationNo: '107000000002' },
    }),
    'for another declaration'
  );
  t.notOk(signedHas({ ...signed, v: 2 }, 'record', papers), 'not readable');
  t.notOk(signedHas(null, 'record', papers));
  t.end();
});
