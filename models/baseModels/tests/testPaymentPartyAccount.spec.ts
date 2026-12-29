/**
 * Which receivable or payable account a payment starts with: the party's own
 * default account, before the invoice's. A party that is both customer and
 * supplier has one default account for two sides, so there it isn't used.
 *
 * All names and figures are made up (shared rule 9).
 */
import { Doc } from 'fyo/model/doc';
import { ModelNameEnum } from 'models/types';
import test from 'tape';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Payment } from '../Payment/Payment';

const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const SIDES = [
  {
    kind: 'Receivable',
    type: 'Receive',
    role: 'Customer',
    schemaName: ModelNameEnum.SalesInvoice,
    field: 'account',
  },
  {
    kind: 'Payable',
    type: 'Pay',
    role: 'Supplier',
    schemaName: ModelNameEnum.PurchaseInvoice,
    field: 'paymentAccount',
  },
] as const;

const make = async (schemaName: string, value: Record<string, unknown>) => {
  const doc = fyo.doc.getNewDoc(schemaName, value as never);
  await doc.sync();
  return doc;
};

for (const { kind, type, role, schemaName, field } of SIDES)
  test(`${type}: the party's own account, then the invoice's`, async (t) => {
    const [first] = (await fyo.db.getAll(ModelNameEnum.Account, {
      fields: ['name', 'parentAccount', 'rootType'],
      filters: { accountType: kind, isGroup: false },
    })) as { name: string; parentAccount: string; rootType: string }[];
    const account = async (name: string) =>
      (
        await make(ModelNameEnum.Account, {
          name,
          accountType: kind,
          rootType: first.rootType,
          parentAccount: first.parentAccount,
        })
      ).name!;
    const own = await account(`${kind} own`);
    const ofBill = await account(`${kind} on the invoice`);
    const item = `${kind} thing`;
    await make(ModelNameEnum.Item, { name: item, rate: 100, for: 'Both' });

    const starts = async (party: Doc, withInvoice: boolean) => {
      const lines = [];
      if (withInvoice) {
        const invoice = await make(schemaName, {
          party: party.name,
          account: ofBill,
          date: '2026-03-10',
          items: [{ item, rate: 100, quantity: 1 }],
        });
        await invoice.submit();
        lines.push({
          referenceType: schemaName,
          referenceName: invoice.name,
          amount: fyo.pesa(100),
        });
      }
      const payment = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
        date: '2026-03-11',
        paymentMethod: 'Cash',
        for: lines,
      }) as Payment;
      await payment.set('paymentType', type);
      await payment.set('party', party.name!);
      return payment.get(field);
    };

    const party = (name: string, more: Record<string, unknown>) =>
      make(ModelNameEnum.Party, { name: `${name} ${kind}`, ...more });
    const one = await party('One side', { role, defaultAccount: own });
    t.equal(await starts(one, false), own, 'no invoice: its own account');
    t.equal(await starts(one, true), own, 'and before the invoice’s');
    const both = await party('Both sides', {
      role: 'Both',
      defaultAccount: own,
    });
    t.equal(await starts(both, true), ofBill, 'both sides: the invoice’s');
    t.end();
  });

closeTestFyo(fyo, __filename);
