<script setup lang="ts">
/**
 * Issue 258: a Vietnamese company's 8 % VAT rate, in Settings' Tax group:
 * its last day and legal basis, what is still on it, by name, and the
 * owner's form to record that the State extended it or cut it again
 * (`vatCutExtensions` on POST /api/approvals/settings). The whole answer is
 * saved each time, so a mistake is corrected here too. It posts nothing.
 */
import { computed, nextTick, ref } from 'vue';
import { ApiError } from '../lib/api';
import type { VatCutSettings } from '../lib/api';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { day } from '../lib/format';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import Button from './ui/Button.vue';
import DateField from './ui/DateField.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Input from './ui/Input.vue';
import Label from './ui/Label.vue';
import SettingsRow from './ui/SettingsRow.vue';

const props = defineProps<{
  value: VatCutSettings;
  owner: boolean;
  /** After a save, the page reads the settings again. */
  reload: () => Promise<boolean>;
}>();

/** Names shown per list, then "and n more". */
const SHOWN = 10;

const line = computed(() =>
  t(props.value.inForce ? 'vatCutRow.applies' : 'vatCutRow.ended', {
    date: day(props.value.through),
    basis: props.value.basis,
  })
);
/** An extension recorded, still to come after a gap. */
const again = computed(() => {
  const { through, today, recorded } = props.value;
  const next =
    today && recorded.find((r) => r.from > today && r.from > through);
  return next
    ? t('vatCutRow.again', {
        from: day(next.from),
        through: day(next.through),
        basis: next.basis,
      })
    : '';
});
/** The company's own templates at 8 %. */
const ownNames = computed(() =>
  (props.value.ownTemplates?.names ?? []).join(', ')
);
const lists = computed(() => {
  const v = props.value;
  const { counts, ownTemplates: own } = v;
  return [
    { key: 'items', n: counts.items, names: v.items.map((x) => x.name) },
    {
      key: 'recurring',
      n: counts.recurring,
      names: v.recurring.map((x) => x.name),
    },
    ...(['items', 'recurring'] as const).map((of) => ({
      key: of === 'items' ? 'ownItems' : 'ownRecurring',
      n: own?.[of].length ?? 0,
      names: (own?.[of] ?? []).map((x) => x.name),
    })),
    { key: 'orders', n: counts.orders, names: v.orders.map((x) => x.name) },
    { key: 'quotes', n: counts.quotes, names: v.quotes.map((x) => x.name) },
    { key: 'drafts', n: counts.drafts, names: v.drafts.map((x) => x.name) },
  ]
    .filter((l) => l.n > 0)
    .map((l) => ({
      ...l,
      names: l.names.slice(0, SHOWN).join(', '),
      all: l.names,
      more: Math.max(0, l.n - SHOWN),
    }));
});
/** The lists shown whole (Product/UX: every name can be reached here). */
const whole = ref<string[]>([]);
function toggle(key: string) {
  whole.value = whole.value.includes(key)
    ? whole.value.filter((k) => k !== key)
    : [...whole.value, key];
}

type Row = { from: string; through: string; basis: string };
const rows = ref<Row[]>([]);
const saving = ref(false);
const error = ref('');
const saved = ref('');
/** What a field is refused for: ours before sending, else the server's. */
const issue = ref<{ row: number; field: keyof Row; words: string } | null>(
  null
);

const stored = () => props.value.recorded.map((r) => ({ ...r }));
const dirty = computed(
  () => JSON.stringify(rows.value) !== JSON.stringify(stored())
);
const id = (i: number, field: string) => `vat-cut-${field}-${i}`;
const wrong = (i: number, field: keyof Row) =>
  issue.value?.row === i && issue.value.field === field
    ? issue.value.words
    : null;

function open() {
  saved.value = '';
  error.value = '';
  issue.value = null;
  rows.value = stored();
  if (!rows.value.length) rows.value.push({ from: '', through: '', basis: '' });
}
async function add() {
  rows.value.push({ from: '', through: '', basis: '' });
  await nextTick();
  await focusAfter(`#${id(rows.value.length - 1, 'through')}`);
}
async function remove(i: number) {
  rows.value.splice(i, 1);
  issue.value = null;
  await nextTick();
  await focusAfter('#vat-cut-add');
}
/** Each extension has its last day and its legal text. */
function check(): boolean {
  issue.value = null;
  for (const [i, r] of rows.value.entries())
    for (const field of ['through', 'basis'] as const)
      if (!r[field].trim()) {
        issue.value = { row: i, field, words: t(`vatCutRow.need.${field}`) };
        void focusAfter(`#${id(i, field)}`);
        return false;
      }
  return true;
}
async function save(reason: string) {
  saving.value = true;
  error.value = '';
  issue.value = null;
  try {
    const out = await api.setApprovalSettings(token(), {
      vatCutExtensions: {
        cuts: rows.value.map((r) => ({
          ...(r.from ? { from: r.from } : {}),
          through: r.through,
          basis: r.basis.trim(),
        })),
      },
      ...ownerAct(session.name, reason),
    });
    await props.reload();
    const r = out.vatCutExtensionsRequest;
    saved.value = r?.changed
      ? t('vatCutRow.saved', { id: r.actionId ?? '' })
      : t('settings.unchanged');
  } catch (err) {
    const at = /cuts\[(\d+)\]\.(from|through|basis)$/.exec(
      String(
        (err instanceof ApiError &&
          (err.details as { field?: string } | undefined)?.field) ||
          ''
      )
    );
    if (at) {
      const field = at[2] as keyof Row;
      issue.value = {
        row: Number(at[1]),
        field,
        words: t(`vatCutRow.wrong.${field}`),
      };
      void focusAfter(`#${id(Number(at[1]), field)}`);
    } else error.value = handleError(err);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <SettingsRow
    kind="change"
    id-base="vat-cut"
    :label="t('vatCutRow.title')"
    :value="line"
    :help="t('vatCutRow.help')"
    :read-only="!owner"
    :dirty="dirty"
    :saving="saving"
    :error="error"
    :field-error="!!issue"
    :saved="saved"
    :check="check"
    data-row="vat-cut"
    @open="open"
    @save="save"
  >
    <template #body>
      <p v-if="again" class="text-sm" data-test="vat-cut-again">{{ again }}</p>
      <p
        v-if="ownNames"
        class="wrap-anywhere text-sm"
        data-test="vat-cut-own-templates"
      >
        {{ t('vatCutRow.own', { names: ownNames }) }}
      </p>
      <p
        v-if="!lists.length && !ownNames"
        class="text-sm"
        data-test="vat-cut-none"
      >
        {{ t('vatCutRow.none') }}
      </p>
      <template v-if="lists.length">
        <p class="text-sm font-medium">{{ t('vatCutRow.still') }}</p>
        <ul class="list-disc pl-5 text-sm" data-test="vat-cut-still">
          <li
            v-for="l in lists"
            :key="l.key"
            class="break-words"
            :data-test="`vat-cut-still-${l.key}`"
          >
            <span :id="`vat-cut-list-${l.key}`">{{
              t(`vatCutRow.list.${l.key}`, { n: String(l.n) })
            }}</span>
            <div :id="`vat-cut-names-${l.key}`">
              <ol
                v-if="whole.includes(l.key)"
                class="list-decimal pl-6"
                :data-test="`vat-cut-all-${l.key}`"
              >
                <li v-for="name in l.all" :key="name" class="wrap-anywhere">
                  {{ name }}
                </li>
              </ol>
              <template v-else>
                <span class="wrap-anywhere">{{ l.names }}</span
                ><template v-if="l.more">{{
                  t('vatCutRow.more', { n: String(l.more) })
                }}</template>
              </template>
            </div>
            <Button
              v-if="l.more"
              variant="outline"
              size="sm"
              :aria-expanded="whole.includes(l.key)"
              :aria-controls="`vat-cut-names-${l.key}`"
              :aria-describedby="`vat-cut-list-${l.key}`"
              :data-test="`vat-cut-toggle-${l.key}`"
              @click="toggle(l.key)"
              >{{
                whole.includes(l.key)
                  ? t('vatCutRow.fewer')
                  : t('vatCutRow.showAll', { n: String(l.n) })
              }}</Button
            >
          </li>
        </ul>
        <p class="text-sm text-text-muted" data-test="vat-cut-next">
          {{ t(value.inForce ? 'vatCutRow.next' : 'vatCutRow.nextEnded') }}
        </p>
      </template>
    </template>
    <p class="text-sm">{{ t('vatCutRow.formHelp') }}</p>
    <p v-if="!rows.length" class="text-sm" data-test="vat-cut-cleared">
      {{ t('vatCutRow.cleared') }}
    </p>
    <fieldset
      v-for="(r, i) in rows"
      :key="i"
      class="space-y-2"
      :data-test="`vat-cut-form-${i}`"
    >
      <legend class="text-sm font-medium">
        {{ t('vatCutRow.row', { n: String(i + 1) }) }}
      </legend>
      <div class="space-y-1">
        <Label :for="id(i, 'through')">{{ t('vatCutRow.through') }}</Label>
        <DateField
          :id="id(i, 'through')"
          v-model="r.through"
          blank-when-invalid
          :error="wrong(i, 'through')"
          :data-test="`vat-cut-through-${i}`"
        />
      </div>
      <div class="space-y-1">
        <Label :for="id(i, 'from')">{{ t('vatCutRow.from') }}</Label>
        <DateField
          :id="id(i, 'from')"
          v-model="r.from"
          optional
          :error="wrong(i, 'from')"
          :data-test="`vat-cut-from-${i}`"
        />
        <HelpText :id="id(i, 'from-help')">{{
          t('vatCutRow.fromHelp')
        }}</HelpText>
      </div>
      <div class="space-y-1">
        <Label :for="id(i, 'basis')">{{ t('vatCutRow.basis') }}</Label>
        <Input
          :id="id(i, 'basis')"
          v-model="r.basis"
          maxlength="300"
          :aria-invalid="wrong(i, 'basis') ? true : undefined"
          :aria-describedby="id(i, 'basis-help')"
          :data-test="`vat-cut-basis-${i}`"
        />
        <FieldError v-if="wrong(i, 'basis')" :field="id(i, 'basis')">{{
          wrong(i, 'basis')
        }}</FieldError>
        <HelpText :id="id(i, 'basis-help')">{{
          t('vatCutRow.basisHelp')
        }}</HelpText>
      </div>
      <Button
        variant="ghost"
        size="sm"
        :aria-label="t('vatCutRow.removeLabel', { n: String(i + 1) })"
        :data-test="`vat-cut-remove-${i}`"
        @click="remove(i)"
        >{{ t('vatCutRow.remove') }}</Button
      >
    </fieldset>
    <Button
      id="vat-cut-add"
      variant="outline"
      size="sm"
      data-test="vat-cut-add"
      @click="add"
      >{{ t('vatCutRow.add') }}</Button
    >
  </SettingsRow>
</template>
