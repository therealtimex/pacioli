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
  countryWords,
  sgPairOf,
  taxCodeHelpKey,
  taxCodeIssue,
  taxCodeLabelKey,
  taxRefusalKey,
  typedOrNull,
} from '../lib/companyProfile';
import type { CompanyProfile, LapseKind } from '../lib/companyProfile';
import {
  sgIdentifierBlank,
  sgIdentifierHolds,
  sgIdentifierInput,
  sgWarningWords,
} from '../lib/sgIdentifiers';
import type { SgIdentifiers } from '../lib/sgIdentifiers';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { hasOwnerMenu } from '../lib/nav';
import {
  currencyWithdrawnOf,
  newCompanyLink,
  offersNewCompany,
  withdrawnCurrencyWords,
} from '../lib/withdrawnCurrency';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Icon from './ui/Icon.vue';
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

/** `lapsed`: the approvals the last save lapsed (the closed row links them). */
type RowState = {
  saving: boolean;
  error: string;
  saved: string;
  lapsed: number;
};
const state = ref<Record<string, RowState>>({});
const st = (id: string): RowState =>
  (state.value[id] ??= { saving: false, error: '', saved: '', lapsed: 0 });

/**
 * Product/UX S3-2: where the lapsed approvals are (Approvals, Decided,
 * "Changed since request"), linked from the closed row after the save.
 */
const LAPSED_TO = { path: '/approvals', query: { status: 'stale' } };

const notSet = () => t('company.notSet');
const cc = computed(() => props.company?.countryCode ?? '');
/** Issue 168 (task cur2): the currency is no longer in use. */
const withdrawn = computed(() =>
  currencyWithdrawnOf(props.company?.currencyWithdrawn)
);
const withdrawnWords = computed(() =>
  withdrawn.value
    ? withdrawnCurrencyWords(withdrawn.value, session.lang, t)
    : ''
);
/** The owner, for a currency changed in Pacioli's time (as on Home). */
const withdrawnLink = computed(() => {
  const w = withdrawn.value;
  const c = props.company;
  if (!w || !c || !isOwnerSignIn() || !offersNewCompany(w)) return null;
  return newCompanyLink(
    {
      companyName: c.name ?? '',
      country: c.country ?? '',
      fiscalYearStart: c.fiscalYear?.start,
      fiscalYearEnd: c.fiscalYear?.end,
      chartOfAccounts: c.chart,
    },
    w
  );
});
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

/**
 * What a save says: the words, or (`unread`) longer ones for when the page
 * can't read the settings again and so can't show what the row would.
 */
type Said = string | { words: string; unread: string };

/**
 * `atField` (task set3, set1 FU 6): a refusal the row's field says itself
 * (true: handled; the row stays open with no error box).
 */
async function run(
  id: string,
  work: () => Promise<Said>,
  atField?: (err: unknown) => boolean
): Promise<void> {
  const s = st(id);
  s.saving = true;
  s.error = '';
  s.saved = '';
  s.lapsed = 0;
  try {
    const said = await work();
    const read = await props.reload();
    s.saved =
      typeof said === 'string'
        ? read
          ? said
          : t('company.savedReadFailed', { saved: said })
        : read
        ? said.words
        : t('company.savedReadFailed', { saved: said.unread });
  } catch (err) {
    if (!atField?.(err)) s.error = refusalWords(err);
  } finally {
    s.saving = false;
  }
}

/**
 * "Saved", with the approvals it lapsed when there were some and who acts
 * on them (Product/UX S3-2): the row keeps the count for its link.
 */
function savedWords(id: string, lapsed: number, changed: boolean): string {
  if (!changed) return t('company.unchanged');
  st(id).lapsed = lapsed;
  return lapsed > 0
    ? `${t('company.saved')} ${tn('company.lapsed', lapsed)} ${t(
        'company.lapsedNext'
      )}`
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
  // The rename's reply has no count: the one said before Save is what
  // lapses (the same content rule; testCompanyProfile129).
  const lapsing = props.company?.lapses?.name ?? 0;
  void run('company-name', async () => {
    const out = await api.renameCompany(token(), id, {
      companyName: nameTyped.value.trim(),
      ...ownerAct(session.name, reason),
    });
    if (session.company) session.company.name = out.after;
    return savedWords(
      'company-name',
      lapsing,
      (out.before ?? '') !== out.after
    );
  });
}

/* ------------------------------------------------------------------ */
/* Tax code                                                            */
/* ------------------------------------------------------------------ */
const taxTyped = ref('');
/**
 * Product/UX S3-1: a wrong format is said at the field, which takes focus,
 * before anything is sent (from the first Save on, as the name's).
 */
const taxTried = ref(false);
/**
 * Task set3 (set1 FU 6): a code the server refuses (India's GSTIN, which
 * only the core checks) is said at the field too, the row kept open.
 */
const taxRefused = ref<string | null>(null);
const taxIssue = computed(() =>
  taxTried.value
    ? taxCodeIssue(
        cc.value,
        taxTyped.value,
        !!props.company?.taxCode?.household
      ) ?? taxRefused.value
    : null
);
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
/**
 * A stored value's warning while the field still holds it (SG5 S3), in the
 * form the core stores (sweep-3b): in the stored value's words.
 */
function sgWarningAt(f: SgField): string | null {
  if (!sgIdentifierHolds(f, sgTyped.value[f], sg.value[f])) return null;
  const w = sg.value.warnings.find((x) => x.field === f);
  return w ? sgWarningWords(w, t, true) : null;
}
/** The field's help, then its own words: blank, or the stored warning. */
function sgDescribedBy(f: SgField): string {
  const id = SG_ID[f];
  if (sgBlankAt(f)) return `${id}-help ${id}-blank`;
  return sgWarningAt(f) ? `${id}-help ${id}-warning` : `${id}-help`;
}
const sgStoredWarnings = computed(() =>
  sg.value.warnings.map((w) => sgWarningWords(w, t, true))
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
    ? SG_FIELDS.some(
        (f) => !sgIdentifierHolds(f, sgTyped.value[f], sg.value[f])
      )
    : taxTyped.value !== (props.company?.taxCode?.value ?? '')
);
function openTax() {
  taxTyped.value = props.company?.taxCode?.value ?? '';
  taxTried.value = false;
  taxRefused.value = null;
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
      // Product/UX S3-3: a stored warning is said once, under the closed
      // row in the warning style, not again in the saved line; unless the
      // page can't read the settings again (the row can't show it then).
      const saved = t('sgIds.saved', { id: req.actionId ?? '' });
      const warn = req.warnings.map((w) => sgWarningWords(w, t));
      return { words: saved, unread: [saved, ...warn].join(' ') };
    });
    return;
  }
  taxTried.value = true;
  if (
    taxCodeIssue(cc.value, taxTyped.value, !!props.company?.taxCode?.household)
  ) {
    s.error = '';
    void focusAfter('#company-tax-value');
    return;
  }
  s.error = '';
  taxRefused.value = null;
  void run(
    'company-tax',
    async () => {
      const out = await api.setApprovalSettings(token(), {
        companyTaxCode: { value: typedOrNull(taxTyped.value) },
        ...ownerAct(session.name, reason),
      });
      const req = out.companyTaxCodeRequest;
      return savedWords('company-tax', req?.lapsed ?? 0, !!req?.changed);
    },
    (err) => {
      const key = err instanceof ApiError ? taxRefusalKey(err.details) : null;
      if (!key) return false;
      taxRefused.value = key;
      void focusAfter('#company-tax-value');
      return true;
    }
  );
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
    return savedWords('company-address', req?.lapsed ?? 0, !!req?.changed);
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
    return savedWords(`company-${field}`, req?.lapsed ?? 0, !!req?.changed);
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
  /**
   * issue 120 SG7: open the tax code row (focus on its first field); the
   * page's ?focus=gst-number and ?focus=uen then focus their field.
   */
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
        <template v-if="st('company-name').lapsed" #help
          >{{ t('company.name.help') }}{{ ' '
          }}<router-link
            :to="LAPSED_TO"
            class="link"
            data-test="company-lapsed-link"
            >{{ t('company.lapsedSee') }}</router-link
          ></template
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
        :field-error="!!taxRefused"
        :saved="st('company-tax').saved"
        data-row="company-tax"
        @open="openTax"
        @save="saveTax"
      >
        <template
          v-if="sgStoredWarnings.length || st('company-tax').lapsed"
          #help
          >{{ t(isSg ? 'company.tax.whatSg' : 'company.tax.what')
          }}<template v-if="st('company-tax').lapsed"
            >{{ ' '
            }}<router-link
              :to="LAPSED_TO"
              class="link"
              data-test="company-lapsed-link"
              >{{ t('company.lapsedSee') }}</router-link
            ></template
          ><!-- Product/UX S3-3: the stored warning once, closed only (open,
               the field's Alert says it). -->
          <span
            v-if="sgStoredWarnings.length"
            class="company-warn"
            data-test="sg-ids-stored-warning"
            ><Icon name="warning" class="company-warn-icon" />{{ ' '
            }}{{ sgStoredWarnings.join(' ') }}</span
          ></template
        >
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
            :aria-invalid="!!taxIssue || undefined"
            :aria-describedby="
              [
                taxHelp ? 'company-tax-format' : '',
                taxIssue ? 'company-tax-issue' : '',
              ]
                .filter(Boolean)
                .join(' ') || undefined
            "
            data-test="company-tax-value"
            @update:model-value="taxRefused = null"
          />
          <FieldError
            v-if="taxIssue"
            id="company-tax-issue"
            field="company-tax-value"
            >{{ t(taxIssue) }}</FieldError
          >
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
        <template v-if="st('company-address').lapsed" #help
          >{{ t('company.address.help') }}{{ ' '
          }}<router-link
            :to="LAPSED_TO"
            class="link"
            data-test="company-lapsed-link"
            >{{ t('company.lapsedSee') }}</router-link
          ></template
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
        <template v-if="st('company-email').lapsed" #help
          >{{ t('company.email.help') }}{{ ' '
          }}<router-link
            :to="LAPSED_TO"
            class="link"
            data-test="company-lapsed-link"
            >{{ t('company.lapsedSee') }}</router-link
          ></template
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
        :value="
          countryWords(company.countryCode, company.country, session.lang) ??
          notSet()
        "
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
      >
        <!-- Issue 168 (task cur2, Product/UX cur2 ask 2 Q4): a currency no
             longer in use, said as a note under the value, always (Home's
             attention may be dismissed). Spans: the help line is a <p>. -->
        <template v-if="withdrawn" #help
          ><span
            class="ui-notice-note"
            data-level="note"
            :data-code="withdrawn.code"
            data-test="company-currency-withdrawn"
            ><Icon name="info" class="ui-notice-note-icon" /><span
              class="ui-notice-note-text"
              >{{ withdrawnWords
              }}<template v-if="withdrawnLink"
                >{{ ' '
                }}<router-link
                  :to="withdrawnLink"
                  class="link"
                  data-test="company-currency-withdrawn-new"
                  >{{ t('currencyWithdrawn.newCompany') }}</router-link
                ></template
              ></span
            ></span
          ></template
        >
      </SettingsRow>
      <SettingsRow
        kind="fixed"
        id-base="company-fiscal-year"
        :label="t('company.fiscalYear.label')"
        :value="fiscalYearWords"
        :why="t('company.fiscalYear.why')"
        data-row="company-fiscal-year"
      />
      <SettingsRow
        v-if="company.chart && !hasOwnerMenu()"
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

<style>
/* Product/UX S3-3: Singapore's stored warning under the closed tax row, in
   the warning colour; the open row leaves it to the field's Alert. */
.company-warn {
  display: block;
  margin-top: 0.25rem;
  color: var(--color-status-warn-fg);
}
.company-warn-icon {
  vertical-align: -0.125em;
}
.ui-setting[data-open] .company-warn {
  display: none;
}
</style>
