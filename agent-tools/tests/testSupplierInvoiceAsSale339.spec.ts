/**
 * Issue 339: a supplier's invoice isn't imported as the company's own sale.
 *
 * - The seller of an XML file, or of a list with the seller's column, is
 *   compared with the tax code saved in Pacioli, else with the one given;
 *   with neither the import asks for it. A branch's code (three more digits)
 *   is the company's own.
 * - A list that names the seller and no buyer is a list of purchases.
 * - A cancelled sale to another customer doesn't stop an invoice of the
 *   company's own with the same series and number.
 */
import test from 'tape';
import {
  AGENT_IMPORT_RECORD,
  findImportRecord,
  writeImportRecord,
} from '../imports/records';
import { isOwnTaxCode, seriesKey } from '../imports/vatInvoices';
import { closeAll, make } from './vatCompany287';

type Any = any;
const SI = 'SalesInvoice';
const OWN = '0101112223';
const SUPPLIER = '0109990009';
const BUYER = '0105556667';

const xml = (seller: string, buyer = BUYER, number = 7, net = 1000000) => ({
  name: `${seller}-${number}.xml`,
  content: `<?xml version="1.0" encoding="UTF-8"?><HDon><DLHDon Id="data"><TTChung><KHMSHDon>1</KHMSHDon><KHHDon>C26TAA</KHHDon><SHDon>${number}</SHDon><NLap>2026-08-05</NLap><DVTTe>VND</DVTTe><TGia>1</TGia></TTChung><NDHDon><NBan><Ten>Bên bán</Ten><MST>${seller}</MST></NBan><NMua><Ten>Bên mua ${buyer}</Ten><MST>${buyer}</MST></NMua><DSHHDVu><HHDVu><TChat>1</TChat><STT>1</STT><THHDVu>Dịch vụ</THHDVu><SLuong>1</SLuong><ThTien>${net}</ThTien><TSuat>10%</TSuat></HHDVu></DSHHDVu><TToan><THTTLTSuat><LTSuat><TSuat>10%</TSuat><ThTien>${net}</ThTien><TThue>${
    net / 10
  }</TThue></LTSuat></THTTLTSuat></TToan></NDHDon></DLHDon></HDon>`,
});
const ROW = '1,1,C26TAA,7,05/08/2026';
const HEAD = 'STT,Ký hiệu mẫu số,Ký hiệu hóa đơn,Số hóa đơn,Ngày lập';
const TAIL = 'Tổng tiền chưa thuế,Tổng tiền thuế';

async function company(taxCode: string | null, type: string | null = 'tt133') {
  const c: Any = await make(type);
  if (taxCode) await c.write('update_accounting_settings', { taxCode });
  const sales = (more: Any) => c.write('import_sales_invoices', more);
  c.xml = (files: Any[], more: Any = {}) =>
    sales({ layout: 'einvoice-xml', files, ...more });
  c.list = (content: string, more: Any = {}) =>
    sales({ layout: 'vat-list', content, ...more });
  c.count = () => c.fyo.db.count(SI);
  return c;
}
const why = async (f: () => Promise<Any>): Promise<string> => {
  try {
    await f();
  } catch (e) {
    return `${(e as Any).code} ${(e as Error).message}`;
  }
  return 'not refused';
};
const reasons = (out: Any) => [
  out.created,
  out.refused.map((r: Any) => r.reason),
];

test('XML: the saved tax code is compared, unasked', async (t) => {
  const c = await company(OWN);
  const out = await c.xml([xml(SUPPLIER, OWN)]);
  t.deepEqual(reasons(out), [0, ['not-our-invoice']], 'a supplier’s: refused');
  t.ok(/0109990009, not 0101112223.*purchase/.test(out.refused[0].message));
  t.equal(await c.count(), 0, 'nothing drafted');
  t.equal(
    out.partiesCreated.length,
    0,
    'and the company is no customer of its own'
  );
  t.deepEqual(
    reasons(await c.xml([xml(OWN)], { sellerTaxId: '0101 112-223' })),
    [1, []],
    'its own: drafted, the code given with spaces'
  );
});

test('XML: no tax code saved', async (t) => {
  const c = await company(null);
  const refused = await why(() => c.xml([xml(SUPPLIER, OWN)]));
  t.ok(/sellerTaxId: .*Ask the Human.*taxCode/.test(refused), refused);
  t.equal(await c.count(), 0, 'nothing drafted');
  t.deepEqual(
    reasons(await c.xml([xml(SUPPLIER, OWN), xml(OWN)], { sellerTaxId: OWN })),
    [1, ['not-our-invoice']],
    'given: only its own'
  );
});

test('the code given isn’t the saved one', async (t) => {
  const c = await company(OWN);
  const refused = await why(() =>
    c.xml([xml(SUPPLIER, OWN)], { sellerTaxId: SUPPLIER })
  );
  t.ok(/saved in Pacioli is 0101112223, not 0109990009/.test(refused), refused);
  t.equal(await c.count(), 0, 'the supplier’s code opens nothing');
});

test('a household: its owner’s number, and the older code', async (t) => {
  const c = await company('001099012345', 'household');
  const older = { sellerTaxId: '8001112223' };
  t.deepEqual(
    reasons(await c.xml([xml('001099012345'), xml('8001112223', BUYER, 8)])),
    [1, ['not-our-invoice']],
    'the older code isn’t known'
  );
  const out = await c.xml(
    [xml('8001112223', BUYER, 8), xml(SUPPLIER, OWN, 9)],
    older
  );
  t.deepEqual(
    reasons(out),
    [1, ['not-our-invoice']],
    'given, it counts; a supplier’s still doesn’t'
  );
  t.deepEqual(
    out.sellerNotes,
    [
      "1 invoice is from tax code 8001112223, given as this household's older one. Tell the Human, who knows it from the old tax registration. It ended on 30 June 2025.",
    ],
    'and the Human hears of it'
  );
  const location = await c.xml([xml('8001112223-001', BUYER, 10)], {
    sellerTaxId: '8001112223-001',
  });
  t.equal(location.created, 1, 'a business location’s older code too');
});

test('a household: a supplier’s code isn’t its older one', async (t) => {
  const c = await company('001099012345', 'household');
  const files = [xml(SUPPLIER, '001099012345')];
  const known = await why(() => c.xml(files, { sellerTaxId: SUPPLIER }));
  t.ok(/0109990009 is the tax code of NCC in these books/.test(known), known);
  const branch = await why(() =>
    c.xml(files, { sellerTaxId: `${SUPPLIER}-001` })
  );
  t.ok(/tax code of NCC in these books/.test(branch), 'nor its branch’s');
  const unknown = await c.xml(
    [xml('0107778889', '001099012345'), xml('0107778889', '0107778889', 8)],
    { sellerTaxId: '0107778889' }
  );
  t.deepEqual(
    reasons(unknown),
    [0, ['not-our-invoice', 'not-our-invoice']],
    'not in the books yet: the household is the buyer'
  );
  t.ok(
    /buyer is this household.*purchase/.test(unknown.refused[0].message),
    unknown.refused[0].message
  );
  t.equal(unknown.sellerNotes, undefined, 'nothing came in, nothing to say');
  t.equal(await c.count(), 0, 'nothing drafted');
});

test('a household whose saved code is still the older one', async (t) => {
  const c = await company('8001112223', 'household');
  const out = await c.xml([xml('001099012345')]);
  t.ok(
    /personal number.*ask the Human.*taxCode/.test(out.refused[0].message),
    out.refused[0].message
  );
  const given = await why(() =>
    c.xml([xml('001099012345')], { sellerTaxId: '001099012345' })
  );
  t.ok(/personal number.*ask the Human.*taxCode/.test(given), given);
  const other = await c.xml([xml(SUPPLIER)]);
  t.notOk(
    /personal/.test(other.refused[0].message),
    'a supplier’s ten digits: not that'
  );
  const firm = await company(OWN);
  const person = await firm.xml([xml('001099012345')]);
  t.notOk(
    /personal/.test(person.refused[0].message),
    'nor for a company, which has no such number'
  );
});

test('a branch’s invoice is the company’s own', async (t) => {
  const c = await company(OWN);
  const two = [xml(OWN), xml(`${OWN}-001`, '0107778889')];
  const out = await c.xml(two);
  t.deepEqual(
    reasons(out),
    [2, []],
    'the same series and number as the company’s: both drafted'
  );
  t.deepEqual(
    out.sellerNotes,
    [
      '1 invoice is from branch 0101112223001. If it files its own VAT return, tell the Human before you go on.',
    ],
    'and the branch is named'
  );
  const refused = await c.xml([xml(`${OWN}-002`, SUPPLIER, 11)]);
  t.deepEqual(
    [reasons(refused), refused.sellerNotes],
    [[0, ['party-role']], undefined],
    'one that is refused for another reason isn’t named'
  );
  const again = await c.xml(two);
  t.deepEqual([again.created, again.existing], [0, 2], 'once each');
});

test('a branch’s sale from before, cancelled on purpose', async (t) => {
  const c = await company(OWN);
  const branch = xml(`${OWN}-001`, '0107778889');
  const { name } = (await c.xml([branch])).documents[0];
  await c.post(SI, name);
  await c.post(SI, name, 'cancel');
  // As v0.4.47 recorded it: under the company.
  const key = (who: string) => `${who}|${seriesKey('1C26TAA')}|7`;
  const source = 'vat-invoice-sales';
  const now = await findImportRecord(c.fyo, source, key('self-001'));
  await c.fyo.db.delete(AGENT_IMPORT_RECORD, now!.id);
  await writeImportRecord(c.fyo, {
    source,
    sourceKey: key('self'),
    schemaName: SI,
    name,
    agentId: 'agent',
    key: 'before-339',
  });
  const again = await c.xml([branch]);
  t.deepEqual([again.created, again.existing], [0, 1], 'isn’t drafted again');
  t.equal(
    (await c.xml([xml(`${OWN}-001`, BUYER)])).created,
    1,
    'another customer’s, with that number, is'
  );
});

test('lists: one of purchases is refused, whoever it names', async (t) => {
  const c = await company(OWN);
  for (const [what, content] of [
    [
      'the tax portal’s',
      `${HEAD},MST người bán/MST người xuất hàng,Tên người bán/Tên người xuất hàng,${TAIL}\n${ROW},${SUPPLIER},NCC,1000000,100000`,
    ],
    [
      'only the name says so',
      `${HEAD},Mã số thuế,Tên người bán,${TAIL}\n${ROW},${SUPPLIER},NCC,1000000,100000`,
    ],
    [
      'only the title says so',
      `BẢNG KÊ HÓA ĐƠN HÀNG HÓA DỊCH VỤ MUA VÀO\n${HEAD},Mã số thuế,Tên đơn vị,${TAIL}\n${ROW},${SUPPLIER},NCC,1000000,100000`,
    ],
  ]) {
    const refused = await why(() => c.list(content));
    t.ok(
      /list of purchases.*"(MST người bán.*|Tên người bán|BẢNG KÊ.*MUA VÀO)".*import_purchase_invoices/.test(
        refused
      ),
      `${what}: ${refused}`
    );
  }
  t.equal(await c.count(), 0, 'nothing drafted');
});

test('lists: sales', async (t) => {
  const c = await company(null);
  const buyer = await c.list(
    `${HEAD},MST người mua,Tên người mua,${TAIL}\n${ROW},${BUYER},Khách,1000000,100000`
  );
  t.deepEqual(reasons(buyer), [1, []], 'the buyer named: no code needed');
  const plain = `BẢNG KÊ HÓA ĐƠN MUA VÀO, BÁN RA\n${HEAD},Người bán hàng,Mã số thuế,Tên đơn vị,${TAIL}\n${ROW.replace(
    ',7,',
    ',8,'
  )},Chị Lan,${BUYER},Khách,1000000,100000`;
  t.deepEqual(
    reasons(await c.list(plain)),
    [1, []],
    'a salesperson’s column isn’t the seller’s'
  );
  const both = `${HEAD},MST người bán,Tên người bán,MST người mua,Tên người mua,${TAIL}\n${ROW.replace(
    ',7,',
    ',9,'
  )},${OWN},Mẫu,${BUYER},Khách,1000000,100000\n${ROW},${SUPPLIER},NCC,${OWN},Mẫu,2000000,200000`;
  t.ok(
    /Ask the Human/.test(await why(() => c.list(both))),
    'with the seller’s column the code is needed'
  );
  const out = await c.list(both, { sellerTaxId: OWN });
  t.deepEqual(reasons(out), [1, ['not-our-invoice']], 'each row by its seller');
  t.equal(
    (await c.doc(SI, out.documents[0].name)).party,
    'Khách',
    'and the customer is the buyer'
  );
});

test('lists: a branch’s row beside the company’s, and headings for both', async (t) => {
  const c = await company(OWN);
  const rows = (seller: string, buyer: string) =>
    `${ROW},${seller},Mẫu,${buyer},Khách ${buyer},1000000,100000`;
  const out = await c.list(
    `${HEAD},MST người bán,Tên người bán,MST người mua,Tên người mua,${TAIL}\n${rows(
      OWN,
      BUYER
    )}\n${rows(`${OWN}-001`, BUYER)}`
  );
  t.deepEqual(
    out.invoices,
    2,
    'one series, number and customer, two sellers: two invoices'
  );
  const joint = await c.list(
    `${HEAD},MST người mua/người bán,Tên người mua/người bán,${TAIL}\n${ROW.replace(
      ',7,',
      ',21,'
    )},${BUYER},Khách,1000000,100000`
  );
  t.deepEqual(reasons(joint), [1, []], 'a heading that names both: the buyer');
  const title = await c.list(
    `DANH SÁCH MUA VÀO\n${HEAD},MST người mua,Tên người mua,${TAIL}\n${ROW.replace(
      ',7,',
      ',22,'
    )},${BUYER},Khách,1000000,100000`
  );
  t.deepEqual(reasons(title), [1, []], 'the headings count before the title');
});

test('a cancelled sale: in the way of its own invoice only', async (t) => {
  const c = await company(null);
  // As v0.4.47 let it in: the supplier's invoice, with the supplier's code.
  const wrong = await c.xml([xml(SUPPLIER, OWN)], { sellerTaxId: SUPPLIER });
  const name = wrong.documents[0].name;
  await c.post(SI, name);
  await c.write('update_accounting_settings', { taxCode: OWN });
  t.equal((await c.xml([xml(OWN)])).created, 0, 'while it stands: not yet');
  await c.post(SI, name, 'cancel');
  const own = await c.xml([xml(OWN)]);
  t.deepEqual(
    [own.created, own.conflicts, own.documents[0].replacesCancelled],
    [1, [], undefined],
    'cancelled: the company’s own comes in'
  );
  await c.post(SI, own.documents[0].name);
  await c.post(SI, own.documents[0].name, 'cancel');
  const again = await c.xml([xml(OWN)]);
  t.deepEqual(
    [again.created, again.existing],
    [0, 1],
    'its own invoice, cancelled on purpose, isn’t drafted again'
  );
});

test('whose tax code it is', (t) => {
  t.deepEqual(
    [
      isOwnTaxCode(OWN, OWN),
      isOwnTaxCode(OWN, `${OWN}-001`),
      isOwnTaxCode(OWN, `${OWN}001`),
      isOwnTaxCode(`${OWN}-001`, `${OWN}001`),
      isOwnTaxCode(OWN, ' 0101 112 223 '),
    ],
    [true, true, true, true, true],
    'the company’s, and its branch’s'
  );
  t.deepEqual(
    [
      isOwnTaxCode(OWN, SUPPLIER),
      isOwnTaxCode(OWN, `${SUPPLIER}-001`),
      isOwnTaxCode(`${OWN}-001`, OWN),
      isOwnTaxCode(`${OWN}-001`, `${OWN}-002`),
      isOwnTaxCode('001099012345', '001099012399'),
      isOwnTaxCode(OWN, `${OWN}01`),
      isOwnTaxCode(OWN, ''),
      isOwnTaxCode('', ''),
    ],
    Array(8).fill(false),
    'another’s'
  );
  t.end();
});

test('close', closeAll);
