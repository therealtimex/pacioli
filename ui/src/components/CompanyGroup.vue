<script setup lang="ts">
/**
 * Task set1 (issue 129; Product/UX's settings audit §3.1): Settings'
 * Company group, at the top. What the company is, one row each
 * (SettingsRow, G3 S7):
 *
 * - Name: Change, the Companies page's rename (the same call).
 * - Tax code, named by the country (MST, EIN, UEN and GST registration
 *   number, GSTIN, NIP): Change. Singapore's two numbers keep SG5's call,
 *   words and warnings; every other country's goes to `companyTaxCode`,
 *   which the core checks by its country's rule.
 * - Address, email, phone: Change (`companyContact`, set_company_contact's
 *   write).
 * - Country, currency, fiscal year, chart: Fixed.
 * - The page's own rows after them (its slot): time zone, organization
 *   type.
 *
 * Approved, unposted invoices sign the address, and in Vietnam with
 * e-invoicing on the tax code, email and name too: before Save, the row
 * says how many approvals the change will lapse (the core's count).
 * Anyone but the owner reads: no Change.
 */
import { computed, ref } from 'vue';
import { ApiError } from '../lib/api';
import { ownerAct, renameIssue } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import {
  addressInput,
  addressIssue,
  sgPairOf,
  taxCodeHelpKey,
  taxCodeLabelKey,
  taxRefusalKey,
  typedOrNull,
} from '../lib/companyProfile';
import type { CompanyProfile, LapseKind } from '../lib/companyProfile';
import {
  sgIdentifierBlank,
  sgIdentifierInput,
  sgWarningWords,
} from '../lib/sgIdentifiers';
import type { SgIdentifiers } from '../lib/sgIdentifiers';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Notice from './ui/Notice.vue';
import SettingsGroup from './ui/SettingsGroup.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  /** Null from an older server: only the page's own rows show. */
  company: CompanyProfile | null;
  /** issue 120 SG5: Singapore's pair with its warnings (else null). */
  sgIds: SgIdentifiers | null;
  /** The owner's sign-in: Change; anyone else reads. */
  owner: boolean;
  /** The company's id (the rename's); null: the name can't be changed here. */
  companyId: string | null;
  /** After a save, the page reads the settings again (true when it worked). */
  reload: () => Promise<boolean>;
}>();

type RowState = { saving: boolean; error: string; saved: string };
const state = ref<Record<string, RowState>>({});
const st = (id: string): RowState =>
  (state.value[id] ??= { saving: false, error: '', saved: '' });

const notSet = () => t('company.notSet');
const cc = computed(() => props.company?.countryCode ?? '');
const isSg = computed(() => cc.value === 'sg');

/** The approvals a change of `kind` would lapse, as a line (none: ''). */
function lapseWords(kind: LapseKind): string {
  const n = props.company?.lapses?.[kind] ?? 0;
  return n > 0 ? tn(`company.lapse.${kind}`, n) : '';
}

/** A refusal in the session's words: the tax code's by its code. */
function refusalWords(err: unknown): string {
  if (err instanceof ApiError) {
    const key = taxRefusalKey(err.details);
    if (key) return t(key);
  }
  return handleError(err);
}

async function run(id: string, work: () => Promise<string>): Promise<void> {
  const s = st(id);
  s.saving = true;
  s.error = '';
  s.saved = '';
  try {
    const words = await work();
    const read = await props.reload();
    s.saved = read ? words : t('company.savedReadFailed', { saved: words });
  } catch (err) {
    s.error = refusalWords(err);
  } finally {
    s.saving = false;
  }
}

/** "Saved", with the approvals it lapsed when there were some. */
function savedWords(lapsed: number, changed: boolean): string {
  if (!changed) return t('company.unchanged');
  return lapsed > 0
    ? `${t('company.saved')} ${tn('company.lapsed', lapsed)}`
    : t('company.saved');
}

/* ------------------------------------------------------------------ */
/* Name                                                                */
/* ------------------------------------------------------------------ */
const nameTyped = ref('');
const nameTried = ref(false);
const nameIssue = computed(() =>
  nameTried.value ? renameIssue(nameTyped.value) : null
);
function openName() {
  nameTyped.value = props.company?.name ?? '';
  nameTried.value = false;
}
function saveName(reason: string) {
  nameTried.value = true;
  // What's wrong is said at the field, which takes focus.
  if (renameIssue(nameTyped.value) || !props.companyId) {
    st('company-name').error = '';
    void focusAfter('#company-name-new');
    return;
  }
  st('company-name').error = '';
  const id = props.companyId;
  void run('company-name', async () => {
    const out = await api.renameCompany(token(), id, {
      companyName: nameTyped.value.trim(),
      ...ownerAct(session.name, reason),
    });
    if (session.company) session.company.name = out.after;
    return savedWords(0, (out.before ?? '') !== out.after);
  });
}

/* ------------------------------------------------------------------ */
/* Tax code                                                            */
/* ------------------------------------------------------------------ */
const taxTyped = ref('');
const sg = computed(() =>
  props.company
    ? sgPairOf(props.company, props.sgIds)
    : { uen: null, gstRegistrationNumber: null, warnings: [] }
);
type SgField = 'uen' | 'gstRegistrationNumber';
const SG_FIELDS: SgField[] = ['uen', 'gstRegistrationNumber'];
const SG_ID: Record<SgField, string> = {
  uen: 'sg-ids-uen',
  gstRegistrationNumber: 'sg-ids-gst',
};
const SG_LABEL: Record<SgField, string> = {
  uen: 'sgIds.uen',
  gstRegistrationNumber: 'sgIds.gst',
};
const SG_HELP: Record<SgField, string> = {
  uen: 'sgIds.uenHelp',
  gstRegistrationNumber: 'sgIds.gstHelp',
};
const SG_BLANK: Record<SgField, string> = {
  uen: 'sgIds.blankUen',
  gstRegistrationNumber: 'sgIds.blankGst',
};
const sgTyped = ref<Record<SgField, string>>({
  uen: '',
  gstRegistrationNumber: '',
});
const sgTried = ref(false);
const sgBlankAt = (f: SgField) =>
  sgTried.value && sgIdentifierBlank(sgTyped.value[f]);
/** A stored value's warning while the field still holds it (SG5 S3). */
function sgWarningAt(f: SgField): string | null {
  if (sgTyped.value[f] !== (sg.value[f] ?? '')) return null;
  const w = sg.value.warnings.find((x) => x.field === f);
  return w ? sgWarningWords(w, t) : null;
}
/** The field's help, then its own words: blank, or the stored warning. */
function sgDescribedBy(f: SgField): string {
  const id = SG_ID[f];
  if (sgBlankAt(f)) return `${id}-help ${id}-blank`;
  return sgWarningAt(f) ? `${id}-help ${id}-warning` : `${id}-help`;
}
const sgStoredWarnings = computed(() =>
  sg.value.warnings.map((w) => sgWarningWords(w, t))
);

const taxLabel = computed(() => t(taxCodeLabelKey(cc.value)));
const taxHelp = computed(() => {
  const key = taxCodeHelpKey(cc.value, !!props.company?.taxCode?.household);
  return key ? t(key) : '';
});
const taxValue = computed(() => {
  if (isSg.value)
    return t('company.tax.sgValue', {
      uen: sg.value.uen ?? notSet(),
      gst: sg.value.gstRegistrationNumber ?? notSet(),
    });
  return props.company?.taxCode?.value ?? notSet();
});
const taxDirty = computed(() =>
  isSg.value
    ? SG_FIELDS.some((f) => sgTyped.value[f] !== (sg.value[f] ?? ''))
    : taxTyped.value !== (props.company?.taxCode?.value ?? '')
);
function openTax() {
  taxTyped.value = props.company?.taxCode?.value ?? '';
  sgTyped.value = {
    uen: sg.value.uen ?? '',
    gstRegistrationNumber: sg.value.gstRegistrationNumber ?? '',
  };
  sgTried.value = false;
}
function saveTax(reason: string) {
  const s = st('company-tax');
  if (isSg.value) {
    sgTried.value = true;
    // issue 120 SG5 6: each blank field says what to type at itself; the
    // first takes focus (no row error to pull it away).
    const blank = SG_FIELDS.find((f) => sgIdentifierBlank(sgTyped.value[f]));
    if (blank) {
      s.error = '';
      void focusAfter(`#${SG_ID[blank]}`);
      return;
    }
    s.error = '';
    void run('company-tax', async () => {
      const out = await api.setApprovalSettings(token(), {
        sgIdentifiers: {
          uen: sgIdentifierInput(sgTyped.value.uen),
          gstRegistrationNumber: sgIdentifierInput(
            sgTyped.value.gstRegistrationNumber
          ),
        },
        ...ownerAct(session.name, reason),
      });
      const req = out.sgIdentifiersRequest;
      if (!req?.changed) return t('sgIds.unchanged');
      const warn = req.warnings.map((w) => sgWarningWords(w, t));
      return [t('sgIds.saved', { id: req.actionId ?? '' }), ...warn].join(' ');
    });
    return;
  }
  void run('company-tax', async () => {
    const out = await api.setApprovalSettings(token(), {
      companyTaxCode: { value: typedOrNull(taxTyped.value) },
      ...ownerAct(session.name, reason),
    });
    const req = out.companyTaxCodeRequest;
    return savedWords(req?.lapsed ?? 0, !!req?.changed);
  });
}

/* ------------------------------------------------------------------ */
/* Address, email, phone                                               */
/* ------------------------------------------------------------------ */
type AddressTyped = {
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
};
const ADDRESS_FIELDS: (keyof AddressTyped)[] = [
  'addressLine1',
  'addressLine2',
  'city',
  'state',
  'postalCode',
  'country',
];
const addr = ref<AddressTyped>({
  addressLine1: '',
  addressLine2: '',
  city: '',
  state: '',
  postalCode: '',
  country: '',
});
const addrTried = ref(false);
const addrMissing = computed(() =>
  addrTried.value ? addressIssue(addr.value) : null
);
const storedAddr = (): AddressTyped => {
  const a = props.company?.contact.address;
  return {
    addressLine1: a?.addressLine1 ?? '',
    addressLine2: a?.addressLine2 ?? '',
    city: a?.city ?? '',
    state: a?.state ?? '',
    postalCode: a?.postalCode ?? '',
    country: a?.country ?? props.company?.country ?? '',
  };
};
const addrDirty = computed(() => {
  const was = storedAddr();
  return ADDRESS_FIELDS.some((f) => addr.value[f] !== was[f]);
});
function openAddress() {
  addr.value = storedAddr();
  addrTried.value = false;
}
function saveAddress(reason: string) {
  addrTried.value = true;
  // The first missing field says so and takes focus.
  const missing = addressIssue(addr.value);
  if (missing) {
    st('company-address').error = '';
    void focusAfter(`#company-address-${missing}`);
    return;
  }
  st('company-address').error = '';
  void run('company-address', async () => {
    const out = await api.setApprovalSettings(token(), {
      companyContact: { address: addressInput(addr.value) },
      ...ownerAct(session.name, reason),
    });
    const req = out.companyContactRequest;
    return savedWords(req?.lapsed ?? 0, !!req?.changed);
  });
}

const emailTyped = ref('');
const phoneTyped = ref('');
function openEmail() {
  emailTyped.value = props.company?.contact.email ?? '';
}
function openPhone() {
  phoneTyped.value = props.company?.contact.phone ?? '';
}
function saveContact(field: 'email' | 'phone', reason: string) {
  const typed = field === 'email' ? emailTyped : phoneTyped;
  void run(`company-${field}`, async () => {
    const out = await api.setApprovalSettings(token(), {
      companyContact: { [field]: typedOrNull(typed.value) },
      ...ownerAct(session.name, reason),
    });
    const req = out.companyContactRequest;
    return savedWords(req?.lapsed ?? 0, !!req?.changed);
  });
}

/* ------------------------------------------------------------------ */
/* Fixed                                                               */
/* ------------------------------------------------------------------ */
const fiscalYearWords = computed(() =>
  props.company?.fiscalYear
    ? t('company.fiscalYear.value', {
        start: props.company.fiscalYear.start,
        end: props.company.fiscalYear.end,
      })
    : notSet()
);

defineExpose({
  /** issue 120 SG7: open the tax code row and focus the GST number. */
  openTax: () => taxRow.value?.start(),
});
const taxRow = ref<{ start(): void } | null>(null);
</script>

<template>
  <SettingsGroup
    id-base="company"
    :title="t('company.title')"
    data-group="company"
  >
    <template v-if="company">
      <SettingsRow
        kind="change"
        id-base="company-name"
        :label="t('company.name.label')"
        :value="company.name ?? notSet()"
        :help="t('company.name.help')"
        :read-only="!owner || !companyId"
        :dirty="nameTyped !== (company.name ?? '')"
        :saving="st('company-name').saving"
        :error="st('company-name').error"
        :saved="st('company-name').saved"
        data-row="company-name"
        @open="openName"
        @save="saveName"
      >
        <div class="ui-setting-field">
          <Label for="company-name-new">{{ t('company.name.field') }}</Label>
          <Input
            id="company-name-new"
            v-model="nameTyped"
            maxlength="200"
            autocomplete="organization"
            :aria-invalid="!!nameIssue || undefined"
            :aria-describedby="nameIssue ? 'company-name-issue' : undefined"
            data-test="company-name-new"
          />
          <FieldError
            v-if="nameIssue"
            id="company-name-issue"
            field="company-name-new"
            >{{ t(nameIssue) }}</FieldError
          >
        </div>
        <Notice
          v-if="lapseWords('name')"
          level="attention"
          data-test="company-lapse"
          >{{ lapseWords('name') }}</Notice
        >
      </SettingsRow>

      <SettingsRow
        v-if="company.taxCode"
        ref="taxRow"
        kind="change"
        id-base="company-tax"
        :label="taxLabel"
        :value="taxValue"
        :help="t(isSg ? 'company.tax.whatSg' : 'company.tax.what')"
        :read-only="!owner"
        :dirty="taxDirty"
        :saving="st('company-tax').saving"
        :error="st('company-tax').error"
        :saved="st('company-tax').saved"
        data-row="company-tax"
        @open="openTax"
        @save="saveTax"
      >
        <template v-if="sgStoredWarnings.length" #help>
          <span data-test="sg-ids-stored-warning">{{
            sgStoredWarnings.join(' ')
          }}</span>
        </template>
        <template v-if="isSg">
          <div v-for="f in SG_FIELDS" :key="f" class="ui-setting-field">
            <Label :for="SG_ID[f]">{{ t(SG_LABEL[f]) }}</Label>
            <Input
              :id="SG_ID[f]"
              v-model="sgTyped[f]"
              maxlength="20"
              autocomplete="off"
              :aria-describedby="sgDescribedBy(f)"
              :aria-invalid="sgBlankAt(f) || undefined"
              :data-test="SG_ID[f]"
            />
            <HelpText :id="`${SG_ID[f]}-help`">{{ t(SG_HELP[f]) }}</HelpText>
            <FieldError
              v-if="sgBlankAt(f)"
              :id="`${SG_ID[f]}-blank`"
              :field="SG_ID[f]"
              >{{ t(SG_BLANK[f]) }}</FieldError
            >
            <Alert
              v-if="sgWarningAt(f)"
              :id="`${SG_ID[f]}-warning`"
              tone="warn"
              data-test="sg-ids-warning"
              >{{ sgWarningAt(f) }}</Alert
            >
          </div>
        </template>
        <div v-else class="ui-setting-field">
          <Label for="company-tax-value">{{ taxLabel }}</Label>
          <Input
            id="company-tax-value"
            v-model="taxTyped"
            maxlength="30"
            autocomplete="off"
            spellcheck="false"
            :aria-describedby="taxHelp ? 'company-tax-format' : undefined"
            data-test="company-tax-value"
          />
          <HelpText v-if="taxHelp" id="company-tax-format">{{
            taxHelp
          }}</HelpText>
          <HelpText>{{ t('company.tax.emptyClears') }}</HelpText>
        </div>
        <Notice
          v-if="lapseWords('taxCode')"
          level="attention"
          data-test="company-lapse"
          >{{ lapseWords('taxCode') }}</Notice
        >
      </SettingsRow>

      <SettingsRow
        kind="change"
        id-base="company-address"
        :label="t('company.address.label')"
        :value="company.contact.address?.formatted || notSet()"
        :help="t('company.address.help')"
        :read-only="!owner"
        :dirty="addrDirty"
        :saving="st('company-address').saving"
        :error="st('company-address').error"
        :saved="st('company-address').saved"
        data-row="company-address"
        @open="openAddress"
        @save="saveAddress"
      >
        <div v-for="f in ADDRESS_FIELDS" :key="f" class="ui-setting-field">
          <Label :for="`company-address-${f}`">{{
            t(`company.address.${f}`)
          }}</Label>
          <Input
            :id="`company-address-${f}`"
            v-model="addr[f]"
            :maxlength="
              f === 'postalCode'
                ? 20
                : f === 'city' || f === 'state' || f === 'country'
                ? 100
                : 200
            "
            :autocomplete="
              {
                addressLine1: 'address-line1',
                addressLine2: 'address-line2',
                city: 'address-level2',
                state: 'address-level1',
                postalCode: 'postal-code',
                country: 'country-name',
              }[f]
            "
            :aria-invalid="addrMissing === f || undefined"
            :aria-describedby="
              addrMissing === f ? `company-address-${f}-missing` : undefined
            "
            :data-test="`company-address-${f}`"
          />
          <FieldError
            v-if="addrMissing === f"
            :id="`company-address-${f}-missing`"
            :field="`company-address-${f}`"
            >{{ t('company.address.required') }}</FieldError
          >
        </div>
        <Notice
          v-if="lapseWords('address')"
          level="attention"
          data-test="company-lapse"
          >{{ lapseWords('address') }}</Notice
        >
      </SettingsRow>

      <SettingsRow
        kind="change"
        id-base="company-email"
        :label="t('company.email.label')"
        :value="company.contact.email || notSet()"
        :help="t('company.email.help')"
        :read-only="!owner"
        :dirty="emailTyped !== (company.contact.email ?? '')"
        :saving="st('company-email').saving"
        :error="st('company-email').error"
        :saved="st('company-email').saved"
        data-row="company-email"
        @open="openEmail"
        @save="(r) => saveContact('email', r)"
      >
        <div class="ui-setting-field">
          <Label for="company-email-new">{{ t('company.email.label') }}</Label>
          <Input
            id="company-email-new"
            v-model="emailTyped"
            type="email"
            maxlength="200"
            autocomplete="email"
            data-test="company-email-new"
          />
          <HelpText>{{ t('company.emptyClears') }}</HelpText>
        </div>
        <Notice
          v-if="lapseWords('email')"
          level="attention"
          data-test="company-lapse"
          >{{ lapseWords('email') }}</Notice
        >
      </SettingsRow>

      <SettingsRow
        kind="change"
        id-base="company-phone"
        :label="t('company.phone.label')"
        :value="company.contact.phone || notSet()"
        :help="t('company.phone.help')"
        :read-only="!owner"
        :dirty="phoneTyped !== (company.contact.phone ?? '')"
        :saving="st('company-phone').saving"
        :error="st('company-phone').error"
        :saved="st('company-phone').saved"
        data-row="company-phone"
        @open="openPhone"
        @save="(r) => saveContact('phone', r)"
      >
        <div class="ui-setting-field">
          <Label for="company-phone-new">{{ t('company.phone.label') }}</Label>
          <Input
            id="company-phone-new"
            v-model="phoneTyped"
            type="tel"
            maxlength="100"
            autocomplete="tel"
            data-test="company-phone-new"
          />
          <HelpText>{{ t('company.emptyClears') }}</HelpText>
        </div>
      </SettingsRow>

      <SettingsRow
        kind="fixed"
        id-base="company-country"
        :label="t('company.country.label')"
        :value="company.country ?? notSet()"
        :why="t('company.fixedWhy')"
        data-row="company-country"
      />
      <SettingsRow
        kind="fixed"
        id-base="company-currency"
        :label="t('company.currency.label')"
        :value="company.currency ?? notSet()"
        :why="t('company.fixedWhy')"
        data-row="company-currency"
      />
      <SettingsRow
        kind="fixed"
        id-base="company-fiscal-year"
        :label="t('company.fiscalYear.label')"
        :value="fiscalYearWords"
        :why="t('company.fiscalYear.why')"
        data-row="company-fiscal-year"
      />
      <SettingsRow
        v-if="company.chart"
        kind="fixed"
        id-base="company-chart"
        :label="t('company.chart.label')"
        :value="company.chart"
        :why="t('company.chart.why')"
        data-row="company-chart"
      />
    </template>
    <slot />
  </SettingsGroup>
</template>
