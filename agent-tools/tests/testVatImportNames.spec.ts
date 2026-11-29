/**
 * #13 (lead's rule, r7): the VAT invoice import names a new party apart
 * from an existing one whose name equals it ignoring letter case, spaces and
 * compatibility forms (principalKey), by appending the tax code, as for an
 * exact collision. Parties are still identified by tax code first.
 * Synthetic Vietnamese company (vnFixture) and a synthetic purchase list.
 */
import fs from 'fs';
import path from 'path';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { invokeAgentTool } from '../invoke';
import { approvalsPostingGate } from '../postingGate';
import { setupVnTestFyo } from './vnFixture';

const fyo = getTestFyo({ postingGate: approvalsPostingGate });
setupVnTestFyo(fyo, __filename, { fiscalYear: 2026 });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const LIST = fs.readFileSync(
  path.join(__dirname, 'fixtures', 'vat-purchase-list-synthetic.csv'),
  'utf8'
);
// The fixture's header, then two synthetic rows of our own.
const HEADER = LIST.slice(0, LIST.indexOf('\n1,1,C26AAA') + 1);
const ROWS = [
  '1,1,C26NNN,0000501,2026-07-03,9900000301,CÔNG TY MẪU ĐÔNG Á,Hà Nội,Dịch vụ in ấn,100000,0.1,10000,0,0,110000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã',
  '2,1,C26NNN,0000502,2026-07-04,9900000300,CÔNG TY MẪU TÂY BẮC,Hà Nội,Dịch vụ in ấn,200000,0.1,20000,0,0,220000,VND,Hóa đơn mới,Tổng cục thuế đã nhận không mã',
].join('\n');

const input = () => ({
  idempotencyKey: `vat-names-${Math.random().toString(36).slice(2, 10)}`,
  agentId: 'import-agent',
  reason: 'VAT import names test',
  layout: 'vat-list',
  content: `${HEADER}${ROWS}\n`,
  account: '64227',
});

test('existing parties, one per tax code', async (t) => {
  // Mixed case with diacritics, another tax code than the list's first row.
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty Mẫu Đông Á',
      role: 'Supplier',
      taxId: '9900000299',
    })
    .sync();
  // The second row's tax code, under another spelling of its name.
  await fyo.doc
    .getNewDoc('Party', {
      name: 'Công ty Mẫu Tây Bắc',
      role: 'Supplier',
      taxId: '9900000300',
    })
    .sync();
  t.pass('made');
});

test('a case-only variant gets the tax code; a known tax code finds its party', async (t) => {
  const out = (await invokeAgentTool(fyo, 'import_purchase_invoices', input()))
    .result as Any;
  t.equal(out.created, 2, 'two drafts');
  t.deepEqual(
    out.partiesCreated.map((p: Any) => [p.name, p.taxId]),
    [['CÔNG TY MẪU ĐÔNG Á (9900000301)', '9900000301']],
    'the upper-case name is told apart by its tax code'
  );
  const parties = (await fyo.db.getAllRaw('Party', {
    fields: ['name'],
  })) as Any[];
  t.deepEqual(
    parties.map((p) => p.name).sort(),
    [
      'CÔNG TY MẪU ĐÔNG Á (9900000301)',
      'Công ty Mẫu Tây Bắc',
      'Công ty Mẫu Đông Á',
    ],
    'the known tax code 9900000300 used its party, whatever the name case'
  );

  const again = (
    await invokeAgentTool(fyo, 'import_purchase_invoices', input())
  ).result as Any;
  t.deepEqual(
    [again.created, again.existing, again.partiesCreated],
    [0, 2, []],
    're-import creates nothing'
  );
});

closeTestFyo(fyo, __filename);
