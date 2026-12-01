import { Party as BaseParty } from 'models/baseModels/Party/Party';
import { assertPayee1099 } from './payee1099';

/**
 * Pacioli (#31): a US party's 1099 fields are checked on every save, on
 * every path (agent tool, UI, import): see ./payee1099.ts.
 */
export class Party extends BaseParty {
  async validate() {
    await super.validate();
    const text = (f: string) => (this.get(f) as string | null) || null;
    assertPayee1099({
      is1099Payee: Boolean(this.get('is1099Payee')),
      form1099: text('form1099'),
      box1099: text('box1099'),
      tin: text('tin'),
      role: text('role'),
    });
  }
}
