/**
 * #47 (lead tools-task r39): the order print. A sales order prints as an
 * order confirmation and a purchase order as itself, from the invoice
 * print's model, in en/vi/pl (#59): the expected date, the lines, totals
 * and tax, the payment terms; a draft says only "Draft"; a closed or
 * cancelled order prints its status and why.
 *
 * Every party, item and figure is made up (shared rule 9).
 */
import { ModelNameEnum } from 'models/types';
import { Order } from 'models/baseModels/Order/Order';
import {
  cancelOrder,
  closeOrder,
  confirmOrder,
} from 'models/baseModels/Order/orderActions';
import { resolveSetupWizardOptions } from 'server/core';
import setupInstance from 'setup/setupInstance';
import test from 'tape';
import { closeTestFyo, getTestFyo } from 'tests/helpers';
import { Fyo } from 'fyo';
import { invokeAgentTool } from '../invoke';
import { getPdfEngine } from '../print/pdfEngine';
import { handleViewRequest } from '../viewHttp';
import { accountName, setupVnTestFyo } from './vnFixture';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const TOKEN = 'test-approver-token-order-print-0123';
const SO = ModelNameEnum.SalesOrder;
const PO = ModelNameEnum.PurchaseOrder;
const who = { by: 'order-agent', reason: 'test' };

const read =
  (fyo: Fyo) => async (tool: string, input: Record<string, unknown>) =>
    (await invokeAgentTool(fyo, tool, input)).result as Any;

async function order(
  fyo: Fyo,
  schema: typeof SO | typeof PO,
  values: Record<string, unknown>,
  lines: { item: string; quantity: number; rate: number; tax?: string }[]
) {
  const o = fyo.doc.getNewDoc(schema, values as never) as Order;
  for (const l of lines)
    await o.append('items', {
      item: l.item,
      transferQuantity: l.quantity,
      rate: fyo.pesa(l.rate),
      ...(l.tax ? { tax: l.tax } : {}),
    });
  await o.sync();
  return o.name!;
}

/** The PDF's drawn strings for a document, in a language. */
async function drawn(
  fyo: Fyo,
  schemaName: string,
  name: string,
  language?: string
) {
  const out = await read(fyo)('print_document', {
    schemaName,
    name,
    ...(language ? { language } : {}),
  });
  const r = await getPdfEngine().render(out.print, { fontDirs: [] });
  return { model: out.print, texts: r.texts };
}

/* ------------------------------------------------------------------ */
/* Vietnam                                                             */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo();
  setupVnTestFyo(fyo, `${__filename}-VN`, { fiscalYear: 2026 });

  test('VN setup: a customer, a supplier, a service', async (t) => {
    process.env.PACIOLI_APPROVER_TOKEN = TOKEN;
    for (const [name, role, account] of [
      ['Khách In Đơn', 'Customer', '131'],
      ['NCC In Đơn', 'Supplier', '331'],
    ])
      await fyo.doc
        .getNewDoc(ModelNameEnum.Party, {
          name,
          role,
          defaultAccount: accountName(account),
        })
        .sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Dịch vụ lắp đặt',
        rate: fyo.pesa(1000000),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: accountName('5113-05'),
        expenseAccount: accountName('6422'),
      })
      .sync();
    t.pass('ready');
  });

  test('VN: a sales order with a tax template, from draft to closed, in vi and en', async (t) => {
    const so = await order(
      fyo,
      SO,
      {
        party: 'Khách In Đơn',
        date: '2026-04-01',
        expectedDate: '2026-04-15',
        paymentTermDays: 30,
        terms: 'Giao tại kho bên mua',
      },
      [
        {
          item: 'Dịch vụ lắp đặt',
          quantity: 2,
          rate: 1000000,
          tax: 'VAT-10-OUT',
        },
      ]
    );
    const draft = await drawn(fyo, SO, so);
    const m = draft.model;
    t.deepEqual(
      [m.schemaName, m.language, m.status, m.watermark, m.order],
      [
        SO,
        'vi',
        'draft',
        'DRAFT',
        {
          status: 'draft',
          statusReason: null,
          expectedDate: '2026-04-15',
          paymentTermDays: 30,
        },
      ],
      'the model: a draft order, in Vietnamese'
    );
    t.deepEqual(
      [
        m.totals.netTotal,
        m.taxes.map((x: Any) => x.amount),
        m.totals.grandTotal,
        m.totals.outstanding,
      ],
      ['2000000.00', ['200000.00'], '2200000.00', null],
      'its lines, tax and totals as stored; no outstanding'
    );
    const at = draft.texts.indexOf('Ngày: 2026-04-01');
    t.deepEqual(
      draft.texts.slice(at, at + 5),
      [
        'Ngày: 2026-04-01',
        'Ngày giao dự kiến: 2026-04-15',
        'Trạng thái: Nháp',
        'Tiền tệ: VND',
        'Thời hạn thanh toán: 30 ngày',
      ],
      'date, expected date, status (only "Nháp"), currency, payment terms'
    );
    for (const s of [
      'Xác nhận đơn hàng',
      'Khách hàng',
      'Dịch vụ lắp đặt',
      '2.000.000',
      '200.000',
      '2.200.000',
      'Tổng cộng (VND)',
      'Điều khoản',
      'Giao tại kho bên mua',
      'BẢN NHÁP',
    ])
      t.ok(draft.texts.includes(s), `draft: ${s}`);
    t.notOk(
      draft.texts.some((x) => /^(Lý do|Còn lại)/.test(x)),
      'no reason, no outstanding on a draft'
    );

    await confirmOrder(fyo, { schemaName: SO, name: so, ...who });
    const confirmed = await drawn(fyo, SO, so);
    t.ok(
      confirmed.texts.includes('Trạng thái: Đã xác nhận') &&
        !confirmed.texts.includes('BẢN NHÁP') &&
        !confirmed.texts.some((x) => x.startsWith('Lý do')),
      'confirmed: its status, no watermark, no reason'
    );

    await closeOrder(fyo, {
      schemaName: SO,
      name: so,
      by: 'order-agent',
      reason: 'khách không lấy phần còn lại',
    });
    const closed = await drawn(fyo, SO, so);
    const c = closed.texts.indexOf('Trạng thái: Đã đóng');
    t.deepEqual(
      closed.texts.slice(c, c + 2),
      ['Trạng thái: Đã đóng', 'Lý do: khách không lấy phần còn lại'],
      'closed: its status and why'
    );

    const en = await drawn(fyo, SO, so, 'en');
    for (const s of [
      'Order Confirmation',
      'Expected: 2026-04-15',
      'Status: Closed',
      'Reason: khách không lấy phần còn lại',
      'Payment terms: 30 days',
      'Bill to',
    ])
      t.ok(en.texts.includes(s), `en: ${s}`);
    const pl = await drawn(fyo, SO, so, 'pl');
    t.ok(
      pl.texts.includes('Potwierdzenie zamówienia') &&
        pl.texts.includes('Status: Zamknięte'),
      'pl: Potwierdzenie zamówienia, Zamknięte'
    );
  });

  test('VN: a purchase order cancelled prints its status, why, and the watermark', async (t) => {
    const po = await order(
      fyo,
      PO,
      { party: 'NCC In Đơn', date: '2026-04-02', expectedDate: '2026-04-20' },
      [{ item: 'Dịch vụ lắp đặt', quantity: 1, rate: 500000 }]
    );
    await cancelOrder(fyo, {
      schemaName: PO,
      name: po,
      by: 'order-agent',
      reason: 'đặt nhầm',
    });
    const out = await drawn(fyo, PO, po);
    for (const s of [
      'Đơn đặt hàng',
      'Nhà cung cấp',
      'NCC In Đơn',
      'Trạng thái: Đã hủy',
      'Lý do: đặt nhầm',
      'ĐÃ HỦY',
    ])
      t.ok(out.texts.includes(s), `cancelled PO: ${s}`);
    t.deepEqual(
      [out.model.status, out.model.watermark],
      ['cancelled', 'CANCELLED'],
      'the model'
    );
  });

  test('VN: get_print_data and GET /api/view/print/SalesOrder/…', async (t) => {
    const so = await order(
      fyo,
      SO,
      { party: 'Khách In Đơn', date: '2026-04-03' },
      [{ item: 'Dịch vụ lắp đặt', quantity: 1, rate: 1000000 }]
    );
    const data = await read(fyo)('get_print_data', {
      schemaName: SO,
      name: so,
    });
    t.deepEqual(
      [data.title, data.order.status, data.order.expectedDate],
      ['Sales Order', 'draft', null],
      'get_print_data: the order block'
    );
    const view = await handleViewRequest(
      {
        method: 'GET',
        route: 'print' as never,
        params: { schemaName: SO, name: so },
        query: { language: 'en' },
        headers: { authorization: `Bearer ${TOKEN}` },
      },
      { getFyo: () => fyo }
    );
    t.deepEqual(
      [view.status, (view.payload as Any).print.print.title],
      [200, 'Sales Order'],
      'the view prints an order'
    );
  });

  test('VN: closing', async () => {
    closeTestFyo(fyo, `${__filename}-VN`);
  });
}

/* ------------------------------------------------------------------ */
/* United States                                                       */
/* ------------------------------------------------------------------ */
{
  const fyo = getTestFyo();

  test('US setup and an order confirmation in English', async (t) => {
    const options = await resolveSetupWizardOptions(fyo, {
      country: 'United States',
      companyName: 'Order Print Co',
      fiscalYearStart: '2026-01-01',
    });
    await setupInstance(':memory:', options, fyo);
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, { name: 'Order Buyer', role: 'Customer' })
      .sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Party, {
        name: 'Order Seller',
        role: 'Supplier',
      })
      .sync();
    await fyo.doc
      .getNewDoc(ModelNameEnum.Item, {
        name: 'Install Service',
        rate: fyo.pesa(120),
        for: 'Both',
        itemType: 'Service',
        incomeAccount: 'Service',
        expenseAccount: 'Cost of Goods Sold',
      })
      .sync();
    const so = await order(
      fyo,
      SO,
      {
        party: 'Order Buyer',
        date: '2026-05-04',
        expectedDate: '2026-05-18',
        paymentTermDays: 15,
      },
      [{ item: 'Install Service', quantity: 3, rate: 120.5 }]
    );
    await confirmOrder(fyo, { schemaName: SO, name: so, ...who });
    const out = await drawn(fyo, SO, so);
    t.equal(out.model.language, 'en', "the company's language");
    const at = out.texts.indexOf('Date: 2026-05-04');
    t.deepEqual(
      out.texts.slice(at, at + 5),
      [
        'Date: 2026-05-04',
        'Expected: 2026-05-18',
        'Status: Confirmed',
        'Currency: USD',
        'Payment terms: 15 days',
      ],
      'the facts in English'
    );
    for (const s of [
      'Order Confirmation',
      'Bill to',
      '361.50',
      'Grand total (USD)',
    ])
      t.ok(out.texts.includes(s), `US: ${s}`);
    t.notOk(out.texts.includes('DRAFT'), 'confirmed: no watermark');

    const po = await order(
      fyo,
      PO,
      { party: 'Order Seller', date: '2026-05-05' },
      [{ item: 'Install Service', quantity: 1, rate: 80 }]
    );
    const p = await drawn(fyo, PO, po);
    for (const s of ['Purchase Order', 'Supplier', 'Status: Draft', 'DRAFT'])
      t.ok(p.texts.includes(s), `US PO: ${s}`);
    t.notOk(
      p.texts.some(
        (x) => x.startsWith('Payment terms') || x.startsWith('Expected')
      ),
      'no expected date or terms when the order has none'
    );
  });

  test('US: closing', async () => {
    closeTestFyo(fyo, `${__filename}-US`);
  });
}
