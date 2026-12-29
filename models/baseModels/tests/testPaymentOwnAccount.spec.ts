import test from 'tape';
import {
  AccountRootTypeEnum,
  AccountTypeEnum,
} from 'models/baseModels/Account/types';
import { ModelNameEnum } from 'models/types';
import { closeTestFyo, getTestFyo, setupTestFyo } from 'tests/helpers';
import { Payment } from '../Payment/Payment';

/**
 * A payment on account goes to the party's own default account. Only a party
 * that is customer and supplier has none for both: there the company's counts.
 */
const fyo = getTestFyo();
setupTestFyo(fyo, __filename);

const OWN = { Receive: 'Overseas Debtors', Pay: 'Overseas Creditors' };
const of = async (
  role: 'Customer' | 'Supplier' | 'Both',
  paymentType: 'Receive' | 'Pay',
  defaultAccount?: string
) => {
  const name = `${role} ${paymentType} ${defaultAccount ?? 'none'}`;
  await fyo.doc
    .getNewDoc(ModelNameEnum.Party, { name, role, defaultAccount })
    .sync();
  const doc = fyo.doc.getNewDoc(ModelNameEnum.Payment, {
    paymentType,
    paymentMethod: 'Cash',
  }) as Payment;
  await doc.set('party', name);
  await doc.set('paymentType', paymentType);
  await doc.runFormulas();
  return paymentType === 'Receive' ? doc.account : doc.paymentAccount;
};

test('a payment on account: the account by the party', async (t) => {
  for (const [name, root, parentAccount, accountType] of [
    [
      OWN.Receive,
      AccountRootTypeEnum.Asset,
      'Accounts Receivable',
      AccountTypeEnum.Receivable,
    ],
    [
      OWN.Pay,
      AccountRootTypeEnum.Liability,
      'Accounts Payable',
      AccountTypeEnum.Payable,
    ],
  ])
    await fyo.doc
      .getNewDoc(ModelNameEnum.Account, {
        ...{ name, rootType: root, parentAccount, accountType },
        isGroup: false,
      })
      .sync();
  t.equal(await of('Customer', 'Receive', OWN.Receive), OWN.Receive);
  t.equal(await of('Supplier', 'Pay', OWN.Pay), OWN.Pay);
  // Its account can be for one side only, so the payment doesn't take it.
  const usual = await of('Both', 'Receive');
  t.ok(usual && usual !== OWN.Pay, 'both: an account for money owed to us');
  t.equal(await of('Both', 'Receive', OWN.Pay), usual, 'not its own account');
  t.end();
});

closeTestFyo(fyo, __filename);
