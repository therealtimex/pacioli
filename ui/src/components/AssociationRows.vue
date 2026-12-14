<script setup lang="ts">
/**
 * Task set3 P3 (issue 142; Product/UX sketch S2-1 and Q2): an
 * association's two settings as change rows in Settings' Owners and
 * members group, with the same calls as AssociationCard and LateFeeRule had
 * (POST /api/approvals/settings `associationKind`, `lateFeeRule`).
 *
 * - Kind of association: two radios; changing a kind set before says what
 *   each unit's tick will then mean (K7) before Save.
 * - Late fees: "no late fee" or "charge a late fee"; with "charge", the
 *   rule's five fields, each error at its field. The governing-documents
 *   note comes first. No item posting to 4200 and no rule: no Change, and
 *   the help line says how to get one. No item but a rule: Change opens
 *   with only "no late fee", so the rule can still be cleared.
 */
import { computed, ref, watch } from 'vue';
import type {
  AssociationKind,
  AssociationSettings,
  LateFeeRuleInput,
} from '../lib/api';
import { associationKindRefusal, lateFeeWords } from '../lib/association';
import { ownerAct } from '../lib/companies';
import { amt, num } from '../lib/format';
import { focusAfter } from '../lib/focusHeading';
import { session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Alert from './ui/Alert.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  association: AssociationSettings;
  owner: boolean;
  /** The page's reread after a save. */
  reload: () => unknown;
}>();

/* ---- Kind of association ---- */
const KINDS: AssociationKind[] = ['condominium', 'residential'];
const kindWords = (k: AssociationKind) => t(`settings.association.kind.${k}`);
/** A unit's tick, as Units heads its column (quoted in K7). */
const tickWords = (k: AssociationKind) => t(`propUnits.col.home.${k}`);
const kindRow = ref<{ start(): void } | null>(null);
const now = computed(() => props.association.associationKind ?? null);
const chosen = ref<AssociationKind | ''>('');
const kindSaving = ref(false);
const kindError = ref('');
const kindSaved = ref('');
const tickChange = computed(() =>
  chosen.value && now.value && chosen.value !== now.value
    ? t('settings.association.confirmKind', {
        old: tickWords(now.value),
        new: tickWords(chosen.value),
      })
    : ''
);
function kindOpened() {
  chosen.value = now.value ?? '';
  kindError.value = '';
  kindSaved.value = '';
}
async function saveKind(reason: string) {
  kindError.value = '';
  if (!chosen.value) {
    kindError.value = t('settings.association.choose');
    return;
  }
  if (chosen.value === now.value) {
    kindError.value = t('settings.association.same');
    return;
  }
  const kind = chosen.value;
  kindSaving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      associationKind: kind,
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    kindSaved.value = t('settings.association.done', {
      label: kindWords(kind),
    });
  } catch (err) {
    kindError.value = associationKindRefusal(err, t) ?? handleError(err);
  } finally {
    kindSaving.value = false;
  }
}

/* ---- Late fees ---- */
const feeRow = ref<{ start(): void } | null>(null);
const money = (v: string) => amt(v);
const rule = computed(() => props.association.lateFeeRule ?? null);
const items = computed(() => props.association.lateFeeItems ?? []);
const ruleWords = computed(() =>
  rule.value ? lateFeeWords(rule.value, t, tn, money, num) : t('lateFee.none')
);
/** Nothing to set and nothing to clear: no Change (S2-1). */
const feeLocked = computed(() => !items.value.length && !rule.value);

type Form = {
  graceDays: string;
  amount: string;
  percent: string;
  minimumOverdue: string;
  item: string;
};
const fromRule = (): Form => ({
  graceDays: String(rule.value?.graceDays ?? 0),
  amount: rule.value?.amount ?? '',
  percent: rule.value?.percent ?? '',
  minimumOverdue: rule.value?.minimumOverdue ?? '',
  item: rule.value?.item ?? (items.value.length === 1 ? items.value[0] : ''),
});
const form = ref<Form>(fromRule());
/** "none": no late fee (clears a rule); "charge": the five fields. */
const mode = ref<'none' | 'charge'>('none');
const tried = ref(false);
const feeSaving = ref(false);
const feeError = ref('');
/**
 * task set3 P3b v2 (Product/UX P3b S4-1): a row's error is about the choice
 * it was said for; another choice clears it (the next Save says afresh).
 */
watch(mode, () => (feeError.value = ''));
// The verifier's P3b v2 S4: the kind's error, the same way.
watch(chosen, () => (kindError.value = ''));
const feeSaved = ref('');

const MONEY = /^\d{1,12}(\.\d{1,2})?$/;
const PERCENT = /^\d{1,3}(\.\d{1,4})?$/;
const trimmed = computed(() => ({
  graceDays: form.value.graceDays.trim(),
  amount: form.value.amount.trim(),
  percent: form.value.percent.trim(),
  minimumOverdue: form.value.minimumOverdue.trim(),
  item: form.value.item,
}));
/** Each field's error key, as the server would refuse it. */
const errors = computed(() => {
  const f = trimmed.value;
  const out: Partial<Record<keyof Form, string>> = {};
  if (!/^\d{1,3}$/.test(f.graceDays) || Number(f.graceDays) > 365)
    out.graceDays = 'lateFee.err.grace';
  if (f.amount && !MONEY.test(f.amount)) out.amount = 'lateFee.err.amount';
  if (
    f.percent &&
    (!PERCENT.test(f.percent) ||
      Number(f.percent) > 100 ||
      Number(f.percent) <= 0)
  )
    out.percent = 'lateFee.err.percent';
  if (f.minimumOverdue && !MONEY.test(f.minimumOverdue))
    out.minimumOverdue = 'lateFee.err.amount';
  const noAmount = !f.amount || Number(f.amount) === 0;
  const noPercent = !f.percent || Number(f.percent) === 0;
  if (noAmount && noPercent && !out.amount && !out.percent)
    out.amount = 'lateFee.err.fee';
  if (!f.item) out.item = 'lateFee.err.item';
  return out;
});
const ORDER: (keyof Form)[] = [
  'graceDays',
  'amount',
  'percent',
  'minimumOverdue',
  'item',
];
const ID: Record<keyof Form, string> = {
  graceDays: 'late-fee-grace',
  amount: 'late-fee-amount',
  percent: 'late-fee-percent',
  minimumOverdue: 'late-fee-minimum',
  item: 'late-fee-item',
};
const input = computed<LateFeeRuleInput>(() => {
  const f = trimmed.value;
  const opt = (v: string) => (v && Number(v) !== 0 ? v : null);
  return {
    graceDays: Number(f.graceDays),
    amount: opt(f.amount),
    percent: opt(f.percent),
    minimumOverdue: opt(f.minimumOverdue),
    item: f.item,
  };
});
/** The fields say the rule already in force. */
const sameRule = computed(() => {
  const r = rule.value;
  const i = input.value;
  if (!r) return false;
  const same = (a: string | null, b: string | null) =>
    (a === null ? null : Number(a)) === (b === null ? null : Number(b));
  return (
    r.graceDays === i.graceDays &&
    same(r.amount, i.amount) &&
    same(r.percent, i.percent) &&
    same(r.minimumOverdue, i.minimumOverdue) &&
    r.item === i.item
  );
});
const charging = computed(
  () => mode.value === 'charge' && !!items.value.length
);
const shown = (k: keyof Form) =>
  charging.value && tried.value && !!errors.value[k];
const fieldFail = computed(
  () => charging.value && tried.value && ORDER.some((k) => errors.value[k])
);
const feeDirty = computed(() =>
  mode.value === 'none' ? !!rule.value : !sameRule.value
);
const described = (k: keyof Form, help?: string) =>
  [help, shown(k) ? `${ID[k]}-error` : ''].filter(Boolean).join(' ') ||
  undefined;

function feeOpened() {
  form.value = fromRule();
  // The choice in force (task set3 P3b, Product/UX P3a S3-1): with a rule
  // and an item, its fields; with no rule, "no late fee", and the fields
  // once "charge" is picked. Without an item only "no late fee" (S2-1: a
  // rule can still be cleared).
  mode.value = rule.value && items.value.length ? 'charge' : 'none';
  tried.value = false;
  feeError.value = '';
  feeSaved.value = '';
}
async function saveFee(reason: string) {
  feeError.value = '';
  tried.value = true;
  const body = charging.value ? input.value : null;
  if (body) {
    const first = ORDER.find((k) => errors.value[k]);
    if (first) return focusAfter(`#${ID[first]}`);
  }
  if (!feeDirty.value) {
    feeError.value = t(body ? 'lateFee.same' : 'lateFee.sameNone');
    return;
  }
  feeSaving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      lateFeeRule: body,
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    feeSaved.value = body
      ? t('lateFee.done', { rule: lateFeeWords(body, t, tn, money, num) })
      : t('lateFee.cleared');
  } catch (err) {
    feeError.value = handleError(err);
  } finally {
    feeSaving.value = false;
    tried.value = false;
  }
}

defineExpose({
  openKind: () => kindRow.value?.start(),
  // Nothing to set or clear: the row in view, not opened.
  openLateFee: () =>
    feeLocked.value
      ? void focusAfter('[data-row=late-fee] h3')
      : feeRow.value?.start(),
});
</script>

<template>
  <SettingsRow
    ref="kindRow"
    kind="change"
    id-base="association"
    focus-checked="association-kind"
    :label="t('settings.association.kind')"
    :value="now ? kindWords(now) : t('settings.owners.associationUnset')"
    :help="t('settings.association.what')"
    :read-only="!owner"
    :dirty="chosen !== (now ?? '')"
    :saving="kindSaving"
    :error="kindError"
    :saved="kindSaved"
    data-row="association"
    :data-value="now ?? ''"
    @open="kindOpened"
    @save="saveKind"
  >
    <!-- Product/UX r186 S3-2: pl's longest kind wraps in the row at 390. -->
    <fieldset
      class="min-w-0 space-y-2"
      aria-describedby="association-kind-help"
    >
      <legend class="text-sm font-medium mb-1">
        {{ t('settings.association.kind') }}
      </legend>
      <label v-for="k in KINDS" :key="k" class="radio break-words">
        <input
          type="radio"
          name="association-kind"
          :value="k"
          :checked="chosen === k"
          autocomplete="off"
          data-test="association-kind-choice"
          @change="chosen = k"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          kindWords(k)
        }}</span>
      </label>
      <HelpText id="association-kind-help">{{
        t('settings.association.help')
      }}</HelpText>
      <p
        v-if="tickChange"
        class="text-sm font-medium"
        role="status"
        data-test="association-tick-change"
      >
        {{ tickChange }}
      </p>
    </fieldset>
  </SettingsRow>

  <SettingsRow
    ref="feeRow"
    kind="change"
    id-base="late-fee"
    focus-checked="late-fee-mode"
    :label="t('lateFee.title')"
    :value="ruleWords"
    :help="feeLocked ? t('lateFee.noItem') : t('lateFee.what')"
    :read-only="!owner || feeLocked"
    :dirty="feeDirty"
    :saving="feeSaving"
    :error="feeError"
    :field-error="fieldFail"
    :saved="feeSaved"
    data-row="late-fee"
    :data-value="rule ? 'set' : ''"
    @open="feeOpened"
    @save="saveFee"
  >
    <Alert tone="info" data-test="late-fee-note">{{ t('lateFee.note') }}</Alert>
    <fieldset class="min-w-0 space-y-2">
      <legend class="text-sm font-medium mb-1">{{ t('lateFee.title') }}</legend>
      <label class="radio break-words">
        <input
          type="radio"
          name="late-fee-mode"
          value="none"
          :checked="mode === 'none'"
          autocomplete="off"
          data-test="late-fee-none"
          @change="mode = 'none'"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('lateFee.choice.none')
        }}</span>
      </label>
      <label v-if="items.length" class="radio break-words">
        <input
          type="radio"
          name="late-fee-mode"
          value="charge"
          :checked="mode === 'charge'"
          autocomplete="off"
          data-test="late-fee-charge"
          @change="mode = 'charge'"
        />
        <span class="min-w-0 flex-1" data-test="radio-words">{{
          t('lateFee.choice.charge')
        }}</span>
      </label>
      <p v-else class="text-sm" data-test="late-fee-no-item">
        {{ t('lateFee.noItem') }}
      </p>
    </fieldset>
    <div v-if="charging" class="space-y-3" data-test="late-fee-fields">
      <div class="space-y-1">
        <Label :for="ID.graceDays">{{ t('lateFee.field.grace') }}</Label>
        <Input
          :id="ID.graceDays"
          v-model="form.graceDays"
          inputmode="numeric"
          class="tnum w-24"
          :aria-invalid="shown('graceDays') || undefined"
          :aria-describedby="described('graceDays')"
          data-test="late-fee-grace"
        />
        <FieldError
          v-if="shown('graceDays')"
          :id="`${ID.graceDays}-error`"
          field="lateFeeRule.graceDays"
          >{{ t(errors.graceDays!) }}</FieldError
        >
      </div>
      <div class="space-y-1">
        <Label :for="ID.amount">{{ t('lateFee.field.amount') }}</Label>
        <Input
          :id="ID.amount"
          v-model="form.amount"
          inputmode="decimal"
          class="tnum w-32"
          :aria-invalid="shown('amount') || undefined"
          :aria-describedby="described('amount', 'late-fee-amount-help')"
          data-test="late-fee-amount"
        />
        <HelpText id="late-fee-amount-help">{{
          t('lateFee.help.optional')
        }}</HelpText>
        <FieldError
          v-if="shown('amount')"
          :id="`${ID.amount}-error`"
          field="lateFeeRule.amount"
          >{{ t(errors.amount!) }}</FieldError
        >
      </div>
      <div class="space-y-1">
        <Label :for="ID.percent">{{ t('lateFee.field.percent') }}</Label>
        <div class="flex items-center gap-1">
          <Input
            :id="ID.percent"
            v-model="form.percent"
            inputmode="decimal"
            class="tnum w-24"
            :aria-invalid="shown('percent') || undefined"
            :aria-describedby="described('percent', 'late-fee-percent-help')"
            data-test="late-fee-percent"
          />
          <span aria-hidden="true">%</span>
        </div>
        <HelpText id="late-fee-percent-help">{{
          t('lateFee.help.percent')
        }}</HelpText>
        <FieldError
          v-if="shown('percent')"
          :id="`${ID.percent}-error`"
          field="lateFeeRule.percent"
          >{{ t(errors.percent!) }}</FieldError
        >
      </div>
      <div class="space-y-1">
        <Label :for="ID.minimumOverdue">{{ t('lateFee.field.minimum') }}</Label>
        <Input
          :id="ID.minimumOverdue"
          v-model="form.minimumOverdue"
          inputmode="decimal"
          class="tnum w-32"
          :aria-invalid="shown('minimumOverdue') || undefined"
          :aria-describedby="
            described('minimumOverdue', 'late-fee-minimum-help')
          "
          data-test="late-fee-minimum"
        />
        <HelpText id="late-fee-minimum-help">{{
          t('lateFee.help.optional')
        }}</HelpText>
        <FieldError
          v-if="shown('minimumOverdue')"
          :id="`${ID.minimumOverdue}-error`"
          field="lateFeeRule.minimumOverdue"
          >{{ t(errors.minimumOverdue!) }}</FieldError
        >
      </div>
      <div class="min-w-0 space-y-1 max-w-md">
        <Label :for="ID.item">{{ t('lateFee.field.item') }}</Label>
        <Select
          :id="ID.item"
          v-model="form.item"
          class="w-full max-w-full"
          :aria-invalid="shown('item') || undefined"
          :aria-describedby="described('item', 'late-fee-item-help')"
          data-test="late-fee-item"
        >
          <option value="" disabled>{{ t('lateFee.err.item') }}</option>
          <option v-for="i in items" :key="i" :value="i">{{ i }}</option>
        </Select>
        <HelpText id="late-fee-item-help">{{
          t('lateFee.help.item')
        }}</HelpText>
        <FieldError
          v-if="shown('item')"
          :id="`${ID.item}-error`"
          field="lateFeeRule.item"
          >{{ t(errors.item!) }}</FieldError
        >
      </div>
    </div>
  </SettingsRow>
</template>
