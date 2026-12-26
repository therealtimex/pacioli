import { DocValue } from 'fyo/core/types';
import { Doc } from 'fyo/model/doc';
import { ListsMap, ValidationMap } from 'fyo/model/types';
import { ValidationError } from 'fyo/utils/errors';
import { t } from 'fyo/utils/translation';
import { SelectOption } from 'schemas/types';
import { getCountryInfo } from 'utils/misc';
import withdrawn from '../../fixtures/withdrawnCurrencies.json';

export default class SystemSettings extends Doc {
  dateFormat?: string;
  locale?: string;
  displayPrecision?: number;
  internalPrecision?: number;
  hideGetStarted?: boolean;
  countryCode?: string;
  currency?: string;
  version?: string;
  instanceId?: string;
  darkMode?: boolean;
  displayTermsAndConditions?: boolean;
  agentKeyAlways?: string;
  minAppVersion?: string;
  companyCopy?: string;
  ledgerRecord?: string;
  tellOwner?: string;

  /**
   * Issue 363: `agentKeyAlways` is the owner's, set by one act of theirs
   * (agent-tools/agentKeyAlways.ts), which writes it past this model. Any
   * other change of it is refused here, so no later tool can loosen it.
   * Issue 359: the same for `minAppVersion`, which Pacioli itself writes
   * (agent-tools/approvalRules.ts). Issue 376: and for `companyCopy`, the
   * owner's mark that this file is a copy (agent-tools/companyCopy.ts). Issue
   * 361: and for `ledgerRecord` (agent-tools/ledgerRecord.ts). Issue 308: and
   * for `tellOwner` (agent-tools/controls/morning.ts).
   */
  async beforeSync() {
    const differs = async (
      fieldname:
        | 'agentKeyAlways'
        | 'minAppVersion'
        | 'companyCopy'
        | 'ledgerRecord'
        | 'tellOwner'
    ) => {
      const rows = await this.fyo.db.getSingleValues({
        fieldname,
        parent: this.schemaName,
      });
      return (this[fieldname] || null) !== (rows[0]?.value || null);
    };
    if (await differs('agentKeyAlways'))
      throw new ValidationError(
        t`Only the owner changes whether agents always need their key, on Connect your agent.`
      );
    if (await differs('minAppVersion'))
      throw new ValidationError(
        t`Only Pacioli itself changes which version this company file needs.`
      );
    if (await differs('companyCopy'))
      throw new ValidationError(
        t`Only the owner marks this company file as a copy, or takes the mark off, in Settings.`
      );
    if (await differs('ledgerRecord'))
      throw new ValidationError(
        t`Only the owner turns the record of ledger and stock rows on or off, in Settings.`
      );
    if (await differs('tellOwner'))
      throw new ValidationError(
        t`Only the owner chooses which new findings they are told of, on Control findings.`
      );
  }

  validations: ValidationMap = {
    displayPrecision(value: DocValue) {
      if ((value as number) >= 0 && (value as number) <= 9) {
        return;
      }

      throw new ValidationError(
        t`Display Precision should have a value between 0 and 9.`
      );
    },
  };

  static lists: ListsMap = {
    locale() {
      const countryInfo = getCountryInfo();
      return Object.keys(countryInfo)
        .filter((c) => !!countryInfo[c]?.locale)
        .map(
          (c) =>
            ({
              value: countryInfo[c]?.locale,
              label: `${c} (${countryInfo[c]?.locale ?? t`Not Found`})`,
            } as SelectOption)
        );
    },
    currency() {
      const countryInfo = getCountryInfo();
      const currencies = Object.values(countryInfo)
        .map((ci) => ci?.currency as string)
        .filter(Boolean);
      // #168: a company set up in a code countryInfo gave before it was
      // withdrawn (BGN, MRO, …) keeps it, and every save of these settings
      // checks the currency against this list: the first open after an
      // upgrade saves the version (setup/initialization.ts setVersion), so
      // without these the company would not open. Setup never offers them.
      return [
        ...new Set([
          ...currencies,
          ...Object.keys(withdrawn.withdrawnCurrencies),
        ]),
      ];
    },
  };
}
