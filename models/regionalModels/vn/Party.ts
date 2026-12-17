import { Party as BaseParty } from 'models/baseModels/Party/Party';
import { assertFctDefaults, FCT_PARTY_FIELDS } from './fctParty';
import { assertRelatedParty } from './relatedParties';

/**
 * Pacioli (#111 P2): a Vietnamese party's related-party fields are checked
 * on every save, on every path (agent tool, UI, import): see
 * ./relatedParties.ts. #111 P4 (task p111): its foreign contractor tax
 * defaults too: see ./fctParty.ts.
 */
export class Party extends BaseParty {
  async validate() {
    await super.validate();
    assertRelatedParty({
      relatedParty: (this.get('relatedParty') as string | null) || null,
      relatedAlso: this.get('relatedAlso'),
      relatedSince: this.get('relatedSince'),
      relatedUntil: this.get('relatedUntil'),
    });
    await assertFctDefaults(
      this.fyo,
      Object.fromEntries(FCT_PARTY_FIELDS.map((f) => [f, this.get(f)]))
    );
  }
}
