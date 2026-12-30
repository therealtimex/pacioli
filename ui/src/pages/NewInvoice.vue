<script setup lang="ts">
/**
 * #11: a person drafts a sales or purchase invoice in the UI, then may
 * approve and post it themselves (recorded as self-approved), or ask
 * someone else to approve it.
 *
 * - Save draft: POST /api/ui/drafts/sales-invoice or purchase-invoice
 *   (approver token only; the agent's tool and checks). The page checks what
 *   it can (lib/draftForm.ts); the core judges the party, the items and the
 *   tax, and its field errors are shown at the fields. Once saved, the form
 *   is locked.
 * - Taxes and totals are the core's: the form shows quantity × rate before
 *   tax, and the confirmation shows the request's stored content.
 * - Then components/OwnDraftActions.vue.
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import {
  accountField,
  emptyInvoiceLine,
  canFocus,
  firstFound,
  withLineWords,
  focusSelectors,
  invoiceBody,
  invoiceIssues,
  invoiceSubtotal,
  newInvoiceForm,
  saveKey,
  sentItems,
  serverIssues,
  supplierReferenceShown,
  type FormIssue,
  type InvoiceSide,
} from '../lib/draftForm';
import { ApiError } from '../lib/api';
import { pickerOptions, readDimensions } from '../lib/dimensions';
import { session, t } from '../lib/session';
import { amt, decimalsFor, today as localToday } from '../lib/format';
import { withDiscountWords } from '../lib/invoiceDiscount';
import { api, handleError, token } from '../lib/useApi';
import { useBackLink } from '../lib/backLink';
import { PRICE_DECIMALS } from '../lib/typedNumber';
import { accountWords } from '../lib/ownerWords';
import PageHeader from '../components/ui/PageHeader.vue';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import DateField from '../components/ui/DateField.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Textarea from '../components/ui/Textarea.vue';
import OwnDraftActions from '../components/OwnDraftActions.vue';
import FilePicks from '../components/FilePicks.vue';
import SavedDraftFiles from '../components/SavedDraftFiles.vue';
import type { FileChip } from '../lib/sources';
import InvoiceDiscountField from '../components/InvoiceDiscountField.vue';
import TypedNumber from '../components/TypedNumber.vue';
import TypedPrice from '../components/TypedPrice.vue';
import LineDimensionPicker from '../components/LineDimensionPicker.vue';
import LineRestrictionPicker from '../components/LineRestrictionPicker.vue';
import {
  invoiceRestrictionIssue,
  keepsRestrictions,
  readRestrictions,
  restrictionOptions,
} from '../lib/restrictions';
import { isVietnam, taxesForSide } from '../lib/vatReturn';
import { fixedAssetHints, fixedAssetTax } from '../lib/lineAccount';
import { isSingapore, sgGstLabel } from '../lib/sgGst';

const props = defineProps<{ side: InvoiceSide }>();
/** ui r184 (issue 104 P6): an association's purchase line names its component. */
const associationPack = computed(
  () => session.companyView?.reportingPack === 'us-hoa'
);

const SCHEMA = { sales: 'SalesInvoice', purchase: 'PurchaseInvoice' } as const;
const KIND = { sales: 'sales-invoice', purchase: 'purchase-invoice' } as const;

const today = localToday();
const form = ref(newInvoiceForm(today));
const issues = ref<FormIssue[]>([]);
const saving = ref(false);
const refused = ref('');
const saved = ref<{ name: string } | null>(null);
const posted = ref(false);
/**
 * Issue 231 part 3 (Product/UX PRODUCTUX-231-p3.md): its files, chosen
 * before Save and sent after it (SavedDraftFiles), as on New journal entry;
 * the approval and "another" buttons wait for them.
 */
const files = ref<FileChip<File>[]>([]);
const filesSettled = ref(true);
const requested = ref(false);

// The route keeps this page for both sides: start again on a switch.
watch(
  () => props.side,
  () => startAnother()
);

const currency = computed(
  () => session.companyView?.currency ?? session.company?.currency ?? null
);
// ui r183 (core2 r179): a Vietnamese invoice offers its side's VAT only.
const taxes = computed(() =>
  taxesForSide(
    session.companyView?.taxTemplates?.map((x) => x.name) ?? [],
    props.side,
    session.companyView?.country
  )
);
// issue 120 SG4: a Singapore GST code reads "SR - Standard-rated supplies (9%)".
const taxLabel = (name: string) =>
  isSingapore(session.companyView?.country) ? sgGstLabel(name, t) : name;
const subtotal = computed(() => invoiceSubtotal(form.value));
/** Issue 253: on a sale anywhere, on a supplier's bill in Vietnam. */
const offersDiscount = computed(
  () => props.side === 'sales' || isVietnam(session.companyView?.country)
);
const hasRates = computed(
  () => new Set(sentItems(form.value).map((i) => form.value.items[i].tax)).size > 1
);
const discountIssueText = computed(() => {
  const i = issueAt('discount');
  // An amount among its words is the lines' total: as money.
  return i?.params?.amount !== undefined
    ? t(i.key ?? '', { amount: amt(i.params.amount, currency.value) })
    : issueText(i);
});
// Said of a discount that is no longer there, or is another one now.
watch(
  () => form.value.discount,
  () => (issues.value = issues.value.filter((x) => x.field !== 'discount'))
);
/** Issue 381: what a bill's line can post to instead of its item's account. */
const assetAccounts = computed(() =>
  props.side === 'purchase'
    ? session.companyView?.fixedAssetAccounts ?? []
    : []
);
/** Issue 319: for costs paid in advance, in any country that has them. */
const prepaidAccounts = computed(() =>
  props.side === 'purchase' ? session.companyView?.prepaidAccounts ?? [] : []
);
const hintsOf = (account?: string) =>
  fixedAssetHints(assetAccounts.value, account, prepaidAccounts.value)
    .map((h) => t(h.key, h.params))
    .join(' ');
// Issue 238 (lead Q3): the supplier's bill number on a bill, not in Vietnam
// (shown once the company's country is known).
const billNumberShown = computed(() =>
  supplierReferenceShown(props.side, session.companyView?.country)
);
/** Receivable (sales) or payable (purchase) leaf accounts, to suggest. */
const accountChoices = computed(() => {
  const type = props.side === 'sales' ? 'Receivable' : 'Payable';
  const all = session.companyView?.accounts ?? [];
  const parents = new Set(all.map((a) => a.parentAccount).filter(Boolean));
  return all
    .filter((a) => a.accountType === type && !parents.has(a.name))
    .map((a) => a.name);
});
/** As they read on the page: an owner's without numbers, as on Bank. */
const accountNames = computed(() =>
  accountChoices.value.map((name) => ({
    name,
    words: accountWords(name, accountChoices.value),
  }))
);
/** The account behind what was typed or picked. */
const accountOf = (typed: string) =>
  accountNames.value.find((a) => a.words === typed.trim())?.name ?? typed;
const acctField = computed(() => accountField(props.side));
const p = (key: string) => `draft.${props.side}.${key}`;

const issueAt = (field: string) => issues.value.find((i) => i.field === field);
const issueText = (i: FormIssue | undefined) =>
  i ? (i.key ? t(i.key, i.params) : i.message ?? '') : '';
const formIssues = computed(() =>
  issues.value.filter(
    (i) =>
      !/^(party|date|receivableAccount|payableAccount|items\[|discount$)/.test(i.field) &&
      !(vatInvoice.value && /^invoice(Series|Number)$/.test(i.field))
  )
);
/**
 * Issue 242: a Vietnamese company's bill may carry the seller's VAT
 * invoice, so Pacioli drafts each one once (as the imports, issue 240).
 */
const vatInvoice = computed(
  () => props.side === 'purchase' && isVietnam(session.companyView?.country)
);

/**
 * #42 P4 step 3 (lead r81): each line's cost centre and project pickers,
 * offering what a line can take (GET /api/view/dimensions); none when the
 * company has none, or the view can't be read.
 */
const dimOptions = ref<{ costCenters: string[]; projects: string[] }>({
  costCenters: [],
  projects: [],
});
onMounted(async () => {
  try {
    dimOptions.value = pickerOptions(
      readDimensions(
        await api.view<Record<string, unknown>>(token(), 'dimensions')
      )
    );
  } catch {
    /* no pickers: the core's defaults apply */
  }
});
const issueOf = (field: string) => issueText(issueAt(field));
/** The fields a line shows its own issues at. */
const LINE_FIELDS = [
  'item',
  'quantity',
  'rate',
  'tax',
  'description',
  'account',
  'costCenter',
  'project',
  'donorRestriction',
];
/**
 * ui r175 (Product/UX r174 S3): a line's issues with no field of their own
 * on this form (the whole line, `items[0]`, such as a pricing rule while
 * discounts are off; or a field the form doesn't have), said under the line,
 * so a refused Save never says nothing.
 */
const lineIssues = (i: number) =>
  issues.value.filter((x) => {
    const m = /^items\[(\d+)\](?:\.(\w+))?$/.exec(x.field);
    if (!m || Number(m[1]) !== i) return false;
    if (m[2] === 'donorRestriction') return !offersRestriction.value;
    return !m[2] || !LINE_FIELDS.includes(m[2]);
  });

/**
 * ui r174 (#90, agent r219): on the US nonprofit pack, a sales line names
 * the donor restriction its gift belongs to. The page types an item's name
 * and doesn't know its account, so every sales line offers it; the core
 * refuses one whose item doesn't post to income. Not on purchase lines (the
 * core refuses those).
 */
const pack = computed(() => keepsRestrictions(session.companyView));
const restrictions = ref<string[]>([]);
const offersRestriction = computed(
  () => props.side === 'sales' && pack.value
);
onMounted(async () => {
  if (!pack.value) return;
  try {
    restrictions.value = restrictionOptions(
      readRestrictions(
        await api.view<Record<string, unknown>>(token(), 'donor-restrictions', {
          status: 'all',
        })
      )
    );
  } catch {
    /* none offered: the core still checks the line */
  }
});

function addLine() {
  form.value.items.push(emptyInvoiceLine());
}
function removeLine(i: number) {
  if (form.value.items.length > 1) form.value.items.splice(i, 1);
}

async function focusFirstIssue() {
  await nextTick();
  const first = issues.value[0];
  if (!first) return;
  // ui r175 (Product/UX r174 S3): the control, then the place, then the
  // line (lib/draftForm focusSelectors).
  // ui r177: a match that can't take focus (a FieldError span) is passed.
  const el = firstFound(
    focusSelectors(first.field),
    (sel) => document.querySelector<HTMLElement>(sel),
    canFocus
  );
  el?.focus();
}

async function save() {
  refused.value = '';
  issues.value = invoiceIssues(form.value, decimalsFor(currency.value));
  if (issues.value.length) return focusFirstIssue();
  saving.value = true;
  try {
    const out = await api.createDraft(
      token(),
      KIND[props.side],
      invoiceBody(
        { ...form.value, account: accountOf(form.value.account) },
        props.side,
        session.name,
        saveKey(Date.now(), Math.random, 'inv'),
        decimalsFor(currency.value)
      )
    );
    const d = out.draft as { name?: string; invoice?: { name?: string } };
    saved.value = { name: String(d.invoice?.name ?? d.name ?? '') };
    // Task u126 (Product/UX SG4 S4-4): the notice, not the page body.
    await nextTick();
    if (typeof document !== 'undefined')
      document.getElementById('inv-saved')?.focus();
  } catch (err) {
    // Issue 242: that VAT invoice is in the books already: said at the number.
    const held = (err as ApiError).details as
      | { document?: unknown; field?: unknown }
      | undefined;
    if (
      err instanceof ApiError &&
      err.status === 409 &&
      vatInvoice.value &&
      held?.field === 'invoiceNumber' &&
      typeof held.document === 'string'
    ) {
      issues.value = [
        {
          field: 'invoiceNumber',
          key: 'draft.issue.vatInvoiceInBooks',
          params: { document: held.document },
        },
      ];
      return focusFirstIssue();
    }
    if (err instanceof ApiError && err.status === 400) {
      issues.value = serverIssues(
        err.details,
        sentItems(form.value),
        'items',
        err.message
      );
      // ui r176 (agent r222): a line's refusal in the owner's words by its
      // code; the core-added free line once, at the top.
      issues.value = withDiscountWords(
        withLineWords(issues.value),
        form.value.party
      );
      // ui r174 (#90): a restriction refusal on a line, at its picker.
      const one = issues.value.length === 1 ? issues.value[0] : undefined;
      const line = one
        ? form.value.items[Number(/^items\[(\d+)\]/.exec(one.field)?.[1])]
        : undefined;
      const words = one
        ? invoiceRestrictionIssue(err.details, one.field, line?.donorRestriction)
        : null;
      if (one && words) issues.value = [{ ...one, ...words }];
      if (!issues.value.length)
        refused.value = t('draft.refused', { message: err.message });
      return focusFirstIssue();
    }
    refused.value = handleError(err);
  } finally {
    saving.value = false;
  }
}

/**
 * Task u126 (Product/UX SG4 S4-1): a line's tax changed: its tax refusal is
 * cleared (it was red until the next Save, even after "No tax").
 */
function setTax(i: number, value: string) {
  form.value.items[i].tax = value;
  const field = `items[${i}].tax`;
  if (issueAt(field)) issues.value = issues.value.filter((x) => x.field !== field);
}

function startAnother() {
  form.value = newInvoiceForm(today);
  issues.value = [];
  refused.value = '';
  saved.value = null;
  posted.value = false;
  files.value = [];
  requested.value = false;
  filesSettled.value = true;
}
/** Task ga1: back where the form was opened from, else Approvals. */
const { back } = useBackLink(() => ({
  to: { name: 'list' },
  label: t('app.back'),
}));
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" :data-test="`new-${side}`">
    <!-- Task ga1 (G3 area 1, issue 131): a form's PageHeader. -->
    <PageHeader :title="t(p('title'))" :intro="t('draft.intro')" :back="back" />

    <!-- Task u126 (Product/UX SG4 S4-4): focus comes here after a save. -->
    <Alert
      v-if="saved && !posted"
      id="inv-saved"
      tone="info"
      tabindex="-1"
      data-test="draft-saved"
    >
      {{ t('draft.saved', { name: saved.name }) }}
      <router-link
        :to="{
          name: 'document',
          params: { schemaName: SCHEMA[side], name: saved.name },
        }"
        class="link ml-1"
        >{{ t('draft.openDraft') }}</router-link
      >
    </Alert>
    <Alert v-if="refused" tone="error" data-test="draft-refused">{{
      refused
    }}</Alert>
    <Alert
      v-if="formIssues.length"
      tone="error"
      data-test="draft-issues"
      tabindex="-1"
    >
      <!-- ui r176: "Fix the fields marked below" only when one is. -->
      <p v-if="issues.length > formIssues.length" class="font-semibold">
        {{ t('draft.fix') }}
      </p>
      <ul class="list-disc pl-5">
        <li v-for="(i, n) in formIssues" :key="n">{{ issueText(i) }}</li>
      </ul>
    </Alert>

    <Card
      as="form"
      class="p-4 sm:p-6 space-y-4"
      novalidate
      @submit.prevent="save"
    >
      <fieldset :disabled="Boolean(saved) || saving" class="space-y-4">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="space-y-2" data-field="party">
            <Label for="inv-party">{{ t(p('party')) }}</Label>
            <Input
              id="inv-party"
              v-model="form.party"
              maxlength="200"
              autocomplete="off"
              aria-describedby="inv-party-help"
              :aria-invalid="Boolean(issueAt('party'))"
              data-test="inv-party"
            />
            <FieldError v-if="issueAt('party')" field="party">{{
              issueText(issueAt('party'))
            }}</FieldError>
            <HelpText id="inv-party-help">{{ t(p('partyHelp')) }}</HelpText>
          </div>
          <div class="space-y-2" data-field="date">
            <Label for="inv-date">{{ t('draft.date') }}</Label>
            <!-- task w1212 (the bookkeeper's v0.4.16/17 checks): our date field,
                 in the page's words; the browser's own date control read
                 "Month / Day / Year / Show date picker" in its language. -->
            <DateField
              id="inv-date"
              v-model="form.date"
              blank-when-invalid
              :error="issueAt('date') ? issueText(issueAt('date')) : null"
              data-test="inv-date"
            />
          </div>
          <!-- Issue 238 (lead Q3): a bill's own number, outside Vietnam
               (there the e-invoice's series and number name the bill). -->
          <div
            v-if="billNumberShown"
            class="space-y-2"
            data-field="supplierReference"
          >
            <Label for="inv-bill-number">{{
              t('draft.supplierReference')
            }}</Label>
            <Input
              id="inv-bill-number"
              :model-value="form.supplierReference ?? ''"
              @update:model-value="form.supplierReference = String($event)"
              maxlength="140"
              autocomplete="off"
              aria-describedby="inv-bill-number-help"
              data-test="inv-bill-number"
            />
            <HelpText id="inv-bill-number-help">{{
              t('draft.supplierReferenceHelp')
            }}</HelpText>
          </div>
        </div>

        <div v-if="vatInvoice" class="space-y-2" data-test="inv-vat-invoice">
          <!-- Issue 242 (Product/UX S4): from 640 px, the labels, inputs and
               errors share rows, so the inputs stay level when one label
               wraps or one field has an error. The fields' wrappers are
               display: contents, kept for data-field (focus, errors). -->
          <div class="grid gap-y-2 sm:grid-cols-2 sm:gap-x-4">
            <div class="contents" data-field="invoiceSeries">
              <Label
                for="inv-series"
                class="sm:col-start-1 sm:row-start-1 sm:self-end"
                >{{ t(p('invoiceSeries')) }}</Label
              >
              <Input
                id="inv-series"
                :model-value="form.invoiceSeries ?? ''"
                class="sm:col-start-1 sm:row-start-2"
                maxlength="40"
                autocomplete="off"
                spellcheck="false"
                aria-describedby="inv-vat-invoice-help"
                :aria-invalid="Boolean(issueAt('invoiceSeries'))"
                data-test="inv-series"
                @update:model-value="form.invoiceSeries = $event"
              />
              <FieldError
                v-if="issueAt('invoiceSeries')"
                field="invoiceSeries"
                class="sm:col-start-1 sm:row-start-3"
                >{{ issueText(issueAt('invoiceSeries')) }}</FieldError
              >
            </div>
            <div class="contents" data-field="invoiceNumber">
              <Label
                for="inv-number"
                class="mt-2 sm:mt-0 sm:col-start-2 sm:row-start-1 sm:self-end"
                >{{ t(p('invoiceNumber')) }}</Label
              >
              <Input
                id="inv-number"
                :model-value="form.invoiceNumber ?? ''"
                class="tnum sm:col-start-2 sm:row-start-2"
                maxlength="40"
                autocomplete="off"
                inputmode="numeric"
                aria-describedby="inv-vat-invoice-help"
                :aria-invalid="Boolean(issueAt('invoiceNumber'))"
                data-test="inv-number"
                @update:model-value="form.invoiceNumber = $event"
              />
              <FieldError
                v-if="issueAt('invoiceNumber')"
                field="invoiceNumber"
                class="sm:col-start-2 sm:row-start-3"
                >{{ issueText(issueAt('invoiceNumber')) }}</FieldError
              >
            </div>
          </div>
          <HelpText id="inv-vat-invoice-help">{{
            t(p('vatInvoiceHelp'))
          }}</HelpText>
        </div>

        <div class="space-y-2" :data-field="acctField">
          <Label for="inv-account">{{ t(p('account')) }}</Label>
          <Input
            id="inv-account"
            v-model="form.account"
            list="inv-accounts"
            maxlength="200"
            autocomplete="off"
            aria-describedby="inv-account-help"
            :aria-invalid="Boolean(issueAt(acctField))"
            data-test="inv-account"
          />
          <datalist id="inv-accounts">
            <option v-for="a in accountNames" :key="a.name" :value="a.words" />
          </datalist>
          <FieldError v-if="issueAt(acctField)" :field="acctField">{{
            issueText(issueAt(acctField))
          }}</FieldError>
          <HelpText id="inv-account-help">{{ t(p('accountHelp')) }}</HelpText>
        </div>

        <section class="space-y-3" :aria-label="t('draft.items')">
          <h2 class="font-semibold text-lg">{{ t('draft.items') }}</h2>
          <fieldset
            v-for="(l, i) in form.items"
            :key="i"
            class="draft-line draft-line-invoice"
            :data-line="i"
            data-test="inv-line"
          >
            <legend class="draft-line-legend">
              {{ t('draft.line', { n: i + 1 }) }}
            </legend>
            <div class="space-y-1" :data-field="`items[${i}].item`">
              <Label :for="`inv-item-${i}`">{{ t('draft.col.item') }}</Label>
              <Input
                :id="`inv-item-${i}`"
                v-model="l.item"
                maxlength="200"
                autocomplete="off"
                :aria-invalid="Boolean(issueAt(`items[${i}].item`))"
                data-test="inv-item"
              />
              <FieldError
                v-if="issueAt(`items[${i}].item`)"
                :field="`items[${i}].item`"
                >{{ issueText(issueAt(`items[${i}].item`)) }}</FieldError
              >
            </div>
            <div class="space-y-1" :data-field="`items[${i}].quantity`">
              <Label :for="`inv-qty-${i}`">{{ t('draft.col.quantity') }}</Label>
              <Input
                :id="`inv-qty-${i}`"
                v-model="l.quantity"
                inputmode="decimal"
                class="tnum text-right"
                :aria-invalid="Boolean(issueAt(`items[${i}].quantity`))"
                data-test="inv-qty"
              />
              <TypedNumber
                :text="l.quantity"
                :how="PRICE_DECIMALS"
                :currency="null"
              />
              <FieldError
                v-if="issueAt(`items[${i}].quantity`)"
                :field="`items[${i}].quantity`"
                >{{ issueText(issueAt(`items[${i}].quantity`)) }}</FieldError
              >
            </div>
            <div class="space-y-1" :data-field="`items[${i}].rate`">
              <Label :for="`inv-rate-${i}`">{{ t(p('rate')) }}</Label>
              <Input
                :id="`inv-rate-${i}`"
                v-model="l.rate"
                inputmode="decimal"
                class="tnum text-right"
                :aria-invalid="Boolean(issueAt(`items[${i}].rate`))"
                data-test="inv-rate"
              />
              <TypedPrice
                :text="l.rate"
                :marks="form.priceMarks ?? {}"
                :currency="currency ?? ''"
                :field="`inv-rate-${i}`"
                @answer="form.priceMarks = $event"
              />
              <FieldError
                v-if="issueAt(`items[${i}].rate`)"
                :field="`items[${i}].rate`"
                >{{ issueText(issueAt(`items[${i}].rate`)) }}</FieldError
              >
            </div>
            <!-- Issue 381: a fixed asset's bill, in Vietnam. Before Tax,
                 which depends on it (Product/UX). -->
            <div
              v-if="assetAccounts.length || prepaidAccounts.length"
              class="space-y-1 draft-line-span draft-line-account"
              :data-field="`items[${i}].account`"
            >
              <Label :for="`inv-line-account-${i}`">{{
                t('draft.lineAccount')
              }}</Label>
              <Select
                :id="`inv-line-account-${i}`"
                :model-value="l.account ?? ''"
                class="w-full"
                :aria-invalid="Boolean(issueAt(`items[${i}].account`))"
                :aria-describedby="`inv-line-account-${i}-help`"
                data-test="inv-line-account"
                @update:model-value="l.account = $event"
              >
                <option value="">{{ t('draft.lineAccount.item') }}</option>
                <optgroup
                  v-if="assetAccounts.length"
                  :label="t('draft.lineAccount.assets')"
                >
                  <option
                    v-for="a in assetAccounts"
                    :key="a.name"
                    :value="a.name"
                  >
                    {{ a.name }}
                  </option>
                </optgroup>
                <optgroup
                  v-if="prepaidAccounts.length"
                  :label="t('draft.lineAccount.prepaids')"
                >
                  <option v-for="a in prepaidAccounts" :key="a" :value="a">
                    {{ a }}
                  </option>
                </optgroup>
              </Select>
              <FieldError
                v-if="issueAt(`items[${i}].account`)"
                :field="`items[${i}].account`"
                >{{ issueText(issueAt(`items[${i}].account`)) }}</FieldError
              >
              <HelpText
                :id="`inv-line-account-${i}-help`"
                data-test="inv-line-account-help"
                >{{
                  hintsOf(l.account) ||
                  t(
                    assetAccounts.length
                      ? 'draft.lineAccount.help'
                      : 'draft.lineAccount.helpPrepaid'
                  )
                }}</HelpText
              >
            </div>
            <div
              class="space-y-1 draft-line-tax"
              :data-field="`items[${i}].tax`"
            >
              <Label :for="`inv-tax-${i}`">{{ t('draft.col.tax') }}</Label>
              <Select
                :id="`inv-tax-${i}`"
                :model-value="l.tax"
                class="w-full"
                :aria-invalid="Boolean(issueAt(`items[${i}].tax`))"
                :aria-describedby="
                  issueAt(`items[${i}].tax`)
                    ? `inv-tax-${i}-error`
                    : fixedAssetTax(l, taxes, prepaidAccounts)
                    ? `inv-tax-${i}-asset`
                    : undefined
                "
                data-test="inv-tax"
                @update:model-value="setTax(i, $event)"
              >
                <option value="">{{ t('draft.noTax') }}</option>
                <option v-for="x in taxes" :key="x" :value="x">
                  {{ taxLabel(x) }}
                </option>
              </Select>
              <!-- Task u126 (Product/UX SG4 S4-3): the error is the
                   field's description, read again on coming back. -->
              <FieldError
                v-if="issueAt(`items[${i}].tax`)"
                :id="`inv-tax-${i}-error`"
                :field="`items[${i}].tax`"
                >{{ issueText(issueAt(`items[${i}].tax`)) }}</FieldError
              >
              <p
                v-else-if="fixedAssetTax(l, taxes, prepaidAccounts)"
                :id="`inv-tax-${i}-asset`"
                class="text-sm text-status-warn-fg break-words"
                role="status"
                data-test="inv-tax-asset"
              >
                {{
                  t('draft.lineAccount.tax', {
                    tax: fixedAssetTax(l, taxes, prepaidAccounts) ?? '',
                  })
                }}
              </p>
            </div>
            <div
              class="space-y-1 draft-line-wide"
              :data-field="`items[${i}].description`"
            >
              <Label :for="`inv-desc-${i}`">{{
                t('draft.col.description')
              }}</Label>
              <Input
                :id="`inv-desc-${i}`"
                v-model="l.description"
                maxlength="2000"
                data-test="inv-desc"
              />
            </div>
            <LineDimensionPicker
              v-model:cost-center="l.costCenter"
              v-model:project="l.project"
              :prefix="`items[${i}]`"
              :id-base="`inv-${i}`"
              :options="dimOptions"
              :issue="issueOf"
              :always-project="side === 'purchase' && associationPack"
            />
            <LineRestrictionPicker
              v-if="offersRestriction"
              v-model="l.donorRestriction"
              :prefix="`items[${i}]`"
              :id-base="`inv-${i}`"
              :options="restrictions"
              :issue="issueOf"
            />
            <!-- Task u126 (Product/UX SG4 S3-1, u126 A-S3-1): × last, after
                 Description and the pickers, so Tab goes item, quantity,
                 price, tax, description, pickers, ×; the grid keeps it in
                 row 1 from 640 px. -->
            <div class="draft-line-remove">
              <Button
                v-if="form.items.length > 1"
                variant="ghost"
                size="sm"
                :aria-label="t('draft.removeLine', { n: i + 1 })"
                data-test="inv-remove"
                @click="removeLine(i)"
                >×</Button
              >
            </div>
            <div
              v-if="lineIssues(i).length"
              class="draft-line-issues draft-line-span"
              :data-field="`items[${i}]`"
              tabindex="-1"
              data-test="inv-line-issues"
            >
              <FieldError
                v-for="x in lineIssues(i)"
                :key="x.field"
                :field="x.field"
                >{{ issueText(x) }}</FieldError
              >
            </div>
          </fieldset>
          <div class="flex flex-wrap items-start gap-2">
            <Button
              variant="outline"
              size="sm"
              data-test="inv-add"
              @click="addLine"
            >
              {{ t('draft.addLine') }}
            </Button>
            <InvoiceDiscountField
              v-if="offersDiscount"
              :model-value="form.discount ?? null"
              :side="side"
              :party="form.party"
              :lines="subtotal"
              :currency="currency"
              :has-rates="hasRates"
              :issue="discountIssueText"
              @update:model-value="form.discount = $event"
            />
          </div>
          <p
            v-if="!form.discount"
            class="tnum font-medium"
            role="status"
            data-test="inv-subtotal"
          >
            {{ t('draft.subtotal', { amount: amt(subtotal, currency) }) }}
          </p>
          <HelpText>{{ t('draft.taxByCore') }}</HelpText>
        </section>

        <div class="space-y-2">
          <Label for="inv-terms">{{ t('draft.terms') }}</Label>
          <Textarea
            id="inv-terms"
            v-model="form.terms"
            rows="2"
            maxlength="5000"
            data-test="inv-terms"
          />
        </div>

        <!-- Issue 231 part 3: its files, chosen before Save and sent after
             it; Save stays the last thing on the form. -->
        <section
          v-if="!saved"
          class="space-y-2"
          :aria-label="t('sources.title')"
          data-test="inv-files"
        >
          <h2 class="font-semibold text-lg">{{ t('sources.title') }}</h2>
          <FilePicks v-model="files" :disabled="saving" />
        </section>
      </fieldset>

      <div v-if="!saved" class="flex flex-wrap gap-2">
        <Button type="submit" :loading="saving" data-test="inv-save">
          {{ saving ? t('draft.saving') : t('draft.save') }}
        </Button>
      </div>
    </Card>

    <template v-if="saved">
      <SavedDraftFiles
        :schema-name="SCHEMA[side]"
        :name="saved.name"
        :files="files"
        :requested="requested"
        :posted="posted"
        prefix="inv"
        @settled="filesSettled = $event"
      />
      <OwnDraftActions
        v-if="filesSettled"
        :schema-name="SCHEMA[side]"
        :name="saved.name"
        :summary="form.party"
        @posted="posted = true"
        @asked="requested = true"
      />
      <Button
        v-if="filesSettled"
        variant="outline"
        data-test="inv-another"
        @click="startAnother"
      >
        {{ t(p('another')) }}
      </Button>
    </template>
  </main>
</template>

<style>
/* An invoice line, stacked below 640 px. From 640 px (task u126, Product/UX
   SG4 S3-1): item, quantity, price and × in a row; tax beside the
   description under them; pickers and issues the whole width. Two classes,
   so these columns beat the journal entry's .draft-line (which comes later
   in the built CSS and gave Tax 99 px). */
@media (min-width: 640px) {
  .draft-line.draft-line-invoice {
    grid-template-columns:
      minmax(0, 3fr) minmax(0, 1fr) minmax(0, 1.5fr)
      auto;
  }
  .draft-line-invoice > .draft-line-tax {
    grid-column: 1;
    grid-row: 2;
  }
  .draft-line-invoice > .draft-line-wide {
    grid-column: 2 / -1;
    grid-row: 2;
  }
  /* Issue 381: with the account in row 2, tax and description go under it. */
  .draft-line-invoice > .draft-line-account {
    grid-row: 2;
  }
  .draft-line-account ~ .draft-line-tax,
  .draft-line-account ~ .draft-line-wide {
    grid-row: 3;
  }
  .draft-line-invoice > .draft-line-remove {
    grid-column: 4;
    grid-row: 1;
  }
  .draft-line-invoice > .draft-line-span {
    grid-column: 1 / -1;
  }
}
</style>
