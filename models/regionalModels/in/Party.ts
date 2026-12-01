import { HiddenMap } from 'fyo/model/types';
import { Party as BaseParty } from 'models/baseModels/Party/Party';
import { GSTType } from './types';
import { PartyRole } from 'models/baseModels/Party/types';
import { ModelNameEnum } from 'models/types';
import { assertGstinFree } from './gstinLock';
import { assertPlaceOfSupplyFree, partyStateOf } from './placeOfSupply';

export class Party extends BaseParty {
  gstin?: string;
  role?: PartyRole;
  gstType?: GSTType;
  loyaltyProgram?: string;

  // eslint-disable-next-line @typescript-eslint/require-await
  async beforeSync() {
    const gstin = this.get('gstin') as string | undefined;
    const gstType = this.get('gstType') as GSTType;

    if (gstin && gstType !== 'Registered Regular') {
      this.gstin = '';
    }
  }

  /**
   * #24, lead r12: pointing the party at another address (or none), or a
   * GSTIN of another state where it has no address state, that gives it
   * another place of supply is refused while posted invoices read it
   * (models/regionalModels/in/placeOfSupply.ts). Lead r14: so is a change of
   * GSTIN while it has posted invoices (models/regionalModels/in/gstinLock.ts).
   * Runs after beforeSync, so a GSTIN cleared by a change of GST type counts.
   */
  async validate() {
    await super.validate();
    if (this.notInserted || !this.name) return;
    const stored = (await this.fyo.db.get(ModelNameEnum.Party, this.name, [
      'address',
      'gstin',
    ])) as { address?: unknown; gstin?: unknown };
    // The broader rule first: any posted invoice locks the GSTIN.
    await assertGstinFree(this.fyo, this.name, stored.gstin, this.gstin);
    const stateOf = async (address: unknown) =>
      typeof address === 'string' &&
      address &&
      (await this.fyo.db.exists(ModelNameEnum.Address, address))
        ? await this.fyo.getValue(ModelNameEnum.Address, address, 'state')
        : null;
    await assertPlaceOfSupplyFree(
      this.fyo,
      [
        {
          party: this.name,
          from: partyStateOf(await stateOf(stored.address), stored.gstin),
          to: partyStateOf(await stateOf(this.address), this.gstin),
        },
      ],
      `Changing the address of ${this.name}`
    );
  }

  hidden: HiddenMap = {
    gstin: () => (this.gstType as GSTType) !== 'Registered Regular',
    loyaltyProgram: () => {
      if (!this.fyo.singles.AccountingSettings?.enableLoyaltyProgram) {
        return true;
      }
      return this.role === 'Supplier';
    },
    loyaltyPoints: () => !this.loyaltyProgram || this.role === 'Supplier',
  };
}
