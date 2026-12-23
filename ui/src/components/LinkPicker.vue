<script setup lang="ts">
/**
 * Issue 231: pick the records a journal entry links, on the form before
 * Save and on a saved draft its drafter made (Product/UX S2-3, S3-1, S3-2).
 *
 * - **Search** one type at a time, among posted records, by number, party
 *   or amount (GET /api/view/link-candidates/:type?q=); each result shows
 *   its date, party (an entry: its remark) and amount.
 * - **Chips:** each remove button names its record; after a remove, focus
 *   goes to the next chip's button, else to the search field.
 * - **A refusal** (`refusal`, the core's, at Save) is shown at its chip, which
 *   takes focus; nothing chosen is dropped.
 * The parent saves (the form's body, or POST /api/ui/drafts/journal-entry-
 * links); this only chooses.
 */
import { nextTick, ref, watch } from 'vue';
import {
  LINKABLE,
  MAX_LINKS,
  candidateFacts,
  readRelated,
  type RelatedRecord,
} from '../lib/related';
import { session, t } from '../lib/session';
import { amt, amtNamed, day } from '../lib/format';
import { documentTypeName } from '../lib/docTypes';
import { paymentText } from '../lib/paymentMoney';
import { api, handleError, token } from '../lib/useApi';
import Button from './ui/Button.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const props = withDefaults(
  defineProps<{
    modelValue: RelatedRecord[];
    /** The core's refusal of one chip, in words. */
    refusal?: { index: number; text: string } | null;
    disabled?: boolean;
    /** The id prefix of the fields (one picker per page). */
    idPrefix?: string;
  }>(),
  { refusal: null, disabled: false, idPrefix: 'links' }
);
const emit = defineEmits<{
  (e: 'update:modelValue', v: RelatedRecord[]): void;
}>();

const type = ref<string>(LINKABLE[0]);
const q = ref('');
const results = ref<RelatedRecord[] | null>(null);
const searching = ref(false);
const searchError = ref('');
const full = ref(false);
const searchField = ref<{ focus: () => void } | null>(null);
/** The chips' remove buttons, by index (set from the template). */
const chipButtons: HTMLElement[] = [];
const chipRef = (i: number) => (el: unknown) => {
  if (el instanceof HTMLElement) chipButtons[i] = el;
};

const typeName = (schemaName: string) =>
  schemaName === 'BankStatementLine'
    ? t('linkedRecords.bankLine')
    : documentTypeName(t, schemaName);
const facts = (r: RelatedRecord) => {
  const f = candidateFacts(r);
  return [
    f.date ? day(f.date) : '',
    f.who ?? '',
    r.payment
      ? paymentText(t, r.payment, (a) => amt(a, r.currency))
      : f.total !== null
      ? amtNamed(f.total, f.currency)
      : '',
  ]
    .filter(Boolean)
    .join(' · ');
};
const chosen = (r: RelatedRecord) =>
  props.modelValue.some((c) => c.schemaName === r.schemaName && c.name === r.name);

let timer: ReturnType<typeof setTimeout> | null = null;
let asked = 0;
async function search() {
  const mine = ++asked;
  searching.value = true;
  searchError.value = '';
  try {
    const out = await api.view<{ records?: unknown }>(
      token(),
      `link-candidates/${encodeURIComponent(type.value)}`,
      // Sweep 12-19 item 39: "1.000" read as this page writes numbers.
      { q: q.value.trim(), lang: session.lang }
    );
    if (mine === asked) results.value = readRelated(out.records);
  } catch (err) {
    if (mine === asked) {
      results.value = null;
      searchError.value = handleError(err);
    }
  } finally {
    if (mine === asked) searching.value = false;
  }
}
function later() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(search, 250);
}
watch(type, () => {
  results.value = null;
  void search();
});
watch(q, later);

function add(r: RelatedRecord) {
  full.value = false;
  if (chosen(r)) return;
  if (props.modelValue.length >= MAX_LINKS) {
    full.value = true;
    return;
  }
  emit('update:modelValue', [...props.modelValue, { ...r, how: 'linked' }]);
  // Product/UX S3-1 (screens round): its button turns off once added;
  // focus goes to the search field, never to the page's start.
  searchField.value?.focus();
}
async function remove(i: number) {
  full.value = false;
  emit(
    'update:modelValue',
    props.modelValue.filter((_, j) => j !== i)
  );
  await nextTick();
  chipButtons.length = props.modelValue.length;
  const next = chipButtons[i] ?? chipButtons[i - 1];
  if (next) next.focus();
  else searchField.value?.focus();
}
watch(
  () => props.refusal,
  async (r) => {
    if (!r) return;
    await nextTick();
    chipButtons[r.index]?.focus();
  }
);
</script>

<template>
  <div class="space-y-3" data-test="link-picker">
    <ul
      v-if="modelValue.length"
      class="flex flex-wrap gap-2"
      :aria-label="t('linkedRecords.pick.chosen')"
      data-test="link-chips"
    >
      <li
        v-for="(c, i) in modelValue"
        :key="`${c.schemaName} ${c.name}`"
        class="link-chip"
        :class="refusal && refusal.index === i ? 'link-chip-refused' : ''"
        data-test="link-chip"
      >
        <span class="font-medium"
          >{{ typeName(c.schemaName) }}
          <span class="id">{{ c.name }}</span></span
        >
        {{ ' '
        }}<span v-if="facts(c)" class="text-text-muted text-xs">{{
          facts(c)
        }}</span>
        <button
          :ref="chipRef(i)"
          type="button"
          class="link-chip-remove"
          :aria-label="t('linkedRecords.pick.remove', { name: c.name })"
          :aria-describedby="
            refusal && refusal.index === i ? `${idPrefix}-refusal` : undefined
          "
          :disabled="disabled"
          data-test="link-chip-remove"
          @click="remove(i)"
        >
          ×
        </button>
        <span
          v-if="refusal && refusal.index === i"
          :id="`${idPrefix}-refusal`"
          class="basis-full text-xs text-status-danger-fg"
          role="alert"
          data-test="link-chip-refusal"
          >{{ refusal.text }}</span
        >
      </li>
    </ul>
    <p
      v-if="full"
      class="text-sm text-status-warn-fg"
      role="status"
      data-test="link-full"
    >
      {{ t('linkedRecords.pick.max') }}
    </p>
    <!-- Product/UX S4 (screens round): side by side from 640 px; the
         arbitrary grid class built nothing (Tailwind 2, no JIT). -->
    <div class="flex flex-col gap-2 sm:flex-row">
      <div class="space-y-1 flex-shrink-0">
        <Label :for="`${idPrefix}-type`">{{
          t('linkedRecords.pick.type')
        }}</Label>
        <Select
          :id="`${idPrefix}-type`"
          v-model="type"
          :disabled="disabled"
          data-test="link-type"
        >
          <option v-for="s in LINKABLE" :key="s" :value="s">
            {{ typeName(s) }}
          </option>
        </Select>
      </div>
      <div class="space-y-1 flex-1 min-w-0">
        <Label :for="`${idPrefix}-search`">{{
          t('linkedRecords.pick.search')
        }}</Label>
        <Input
          :id="`${idPrefix}-search`"
          ref="searchField"
          v-model="q"
          type="search"
          autocomplete="off"
          :disabled="disabled"
          :aria-describedby="`${idPrefix}-search-help`"
          data-test="link-search"
          @focus="results === null && !searching ? search() : undefined"
        />
        <p :id="`${idPrefix}-search-help`" class="text-xs text-text-muted">
          {{ t('linkedRecords.pick.searchHelp') }}
        </p>
      </div>
    </div>
    <p v-if="searchError" class="text-sm text-status-danger-fg" role="alert">
      {{ searchError }}
    </p>
    <p v-else-if="searching" class="text-sm text-text-muted" role="status">
      {{ t('linkedRecords.pick.searching') }}
    </p>
    <p
      v-else-if="results && !results.length"
      class="text-sm text-text-muted"
      role="status"
      data-test="link-none"
    >
      {{ t('linkedRecords.pick.none') }}
    </p>
    <ul
      v-if="results && results.length"
      class="space-y-1"
      data-test="link-results"
    >
      <li
        v-for="r in results"
        :key="r.name"
        class="flex flex-wrap items-center gap-x-2 gap-y-1"
        data-test="link-result"
      >
        <Button
          size="sm"
          variant="outline"
          :disabled="disabled || chosen(r)"
          :aria-label="t('linkedRecords.pick.add', { name: r.name })"
          data-test="link-add"
          @click="add(r)"
          >{{ r.name }}</Button
        >
        <span class="text-sm text-text-muted wrap-anywhere">{{
          facts(r)
        }}</span>
      </li>
    </ul>
  </div>
</template>

<style>
.link-chip {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.25rem 0.5rem;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  padding: 0.25rem 0.25rem 0.25rem 0.625rem;
  font-size: 0.875rem;
  max-width: 100%;
}
.link-chip-refused {
  border-color: var(--color-status-danger-border);
}
.link-chip-remove {
  min-width: 1.75rem;
  min-height: 1.75rem;
  border-radius: var(--radius-md);
  color: var(--color-text-muted);
}
.link-chip-remove:hover {
  background: var(--color-hover);
}
.link-chip-remove:focus-visible {
  outline: 2px solid var(--color-focus);
  outline-offset: 1px;
}
</style>
