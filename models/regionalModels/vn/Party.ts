import { Party as BaseParty } from 'models/baseModels/Party/Party';
import { assertRelatedParty } from './relatedParties';

/**
 * Pacioli (#111 P2): a Vietnamese party's related-party fields are checked
 * on every save, on every path (agent tool, UI, import): see
 * ./relatedParties.ts.
 */
export class Party extends BaseParty {
  async validate() {
    await super.validate();
    assertRelatedParty({
      relatedParty: (this.get('relatedParty') as string | null) || null,
      relatedSince: this.get('relatedSince'),
      relatedUntil: this.get('relatedUntil'),
    });
  }
}
