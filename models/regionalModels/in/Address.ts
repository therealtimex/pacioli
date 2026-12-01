import { FormulaMap, ListsMap } from 'fyo/model/types';
import { Address as BaseAddress } from 'models/baseModels/Address/Address';
import { codeStateMap } from 'regional/in';
import { ModelNameEnum } from 'models/types';
import { assertPlaceOfSupplyFree, partyStateOf } from './placeOfSupply';

export class Address extends BaseAddress {
  formulas: FormulaMap = {
    addressDisplay: {
      formula: () => {
        return [
          this.addressLine1,
          this.addressLine2,
          this.city,
          this.state,
          this.country,
          this.postalCode,
        ]
          .filter(Boolean)
          .join(', ');
      },
      dependsOn: [
        'addressLine1',
        'addressLine2',
        'city',
        'state',
        'country',
        'postalCode',
      ],
    },

    pos: {
      formula: () => {
        const stateList = Object.values(codeStateMap).sort();
        const state = this.state as string;
        if (stateList.includes(state)) {
          return state;
        }
        return '';
      },
      dependsOn: ['state'],
    },
  };

  /**
   * #24, lead r12: a change of state that changes the place of supply of a
   * party with posted invoices reading this address is refused
   * (models/regionalModels/in/placeOfSupply.ts).
   */
  async validate() {
    await super.validate();
    if (this.notInserted || !this.name) return;
    const stored = (await this.fyo.db.get(ModelNameEnum.Address, this.name, [
      'state',
    ])) as { state?: unknown };
    const parties = (await this.fyo.db.getAllRaw(ModelNameEnum.Party, {
      fields: ['name', 'gstin'],
      filters: { address: this.name },
    })) as { name: string; gstin?: unknown }[];
    await assertPlaceOfSupplyFree(
      this.fyo,
      parties.map((p) => ({
        party: p.name,
        from: partyStateOf(stored.state, p.gstin),
        to: partyStateOf(this.state, p.gstin),
      })),
      `Changing the state of address ${this.name}`
    );
  }

  static lists: ListsMap = {
    ...BaseAddress.lists,
    pos: () => {
      return Object.values(codeStateMap).sort();
    },
  };
}
