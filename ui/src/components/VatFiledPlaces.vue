<script setup lang="ts">
/**
 * Issue 403: which return has a bill or sale that Pacioli names for an earlier
 * period, where no [37] or [38] tells it. The owner's word; it posts nothing.
 */
import { computed, nextTick, onMounted, reactive, ref, watch } from 'vue';
import { periodName } from '../lib/carLimit';
import { ownerAct } from '../lib/companies';
import { session, t } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { dongOf, type VatFiledPage } from '../lib/vatFiled';
import {
  dongText,
  keyOf,
  nameOfItem,
  type FiledCanBe,
  type FiledPlace,
} from '../lib/vatFiledFor';
import Alert from './ui/Alert.vue';
import Button from './ui/Button.vue';
import FieldError from './ui/FieldError.vue';
import HelpText from './ui/HelpText.vue';
import Label from './ui/Label.vue';
import Select from './ui/Select.vue';

const FIRST = 5;
const props = defineProps<{
  page: VatFiledPage;
  owner: boolean;
  /** Issue 427: opens at this question, and says so. */
  ask?: '22' | 'Sales';
}>();
const emit = defineEmits<{
  (e: 'saved'): void;
  (e: 'changed'): void;
  (e: 'asked'): void;
}>();

const id = computed(() => `vat-filed-places-${props.page.period}`);
const open = ref(false);
const all = ref(false);
const tried = ref(false);
const saving = ref(false);
const error = ref('');
/** By keyOf: what was chosen now. */
const at = reactive<Record<string, string>>({});
const by = reactive<Record<string, string>>({});

const saidOf = (x: FiledCanBe) => x.on.find((o) => o.at);
const answered = (x: FiledCanBe) => !!saidOf(x) || !!x.none;
/** What this return's own [37] or [38] has: said above, line by line. */
const here = computed(
  () =>
    new Set((props.page.countedFor ?? []).flatMap((x) => x.parts.map(keyOf)))
);
/** What no return has yet, and what the owner has said something of. */
const items = computed(() =>
  (props.page.now?.canBe ?? []).filter(
    (x) =>
      x.places &&
      (answered(x) || (dongOf(x.left) > 0n && !here.value.has(keyOf(x))))
  )
);
/** Issue 427: each of these needs an answer, the others only sometimes. */
const below = computed(() => items.value.filter((x) => x.beside));
const sales = computed(() => below.value.filter((x) => !x.in22));
const onlyBelow = computed(() => below.value.length === items.value.length);
const chosen = (x: FiledCanBe) => !!at[keyOf(x)];
/** Which [22] it had is asked under a heading of its own, always in sight. */
const of22 = computed(() => items.value.filter((x) => x.in22));
const others = computed(() => items.value.filter((x) => !x.in22));
const shown = computed(() => {
  if (all.value) return others.value;
  const first = others.value.filter((x) => !chosen(x)).slice(0, FIRST);
  return others.value.filter((x) => chosen(x) || first.includes(x));
});
const groups = computed(() =>
  [
    { is22: false, items: shown.value },
    { is22: true, items: of22.value },
  ].filter((x) => x.items.length)
);
const said = computed(() => items.value.filter(answered));
const name = (p: string) => periodName(p, session.lang, t);
const nameOf = (x: FiledCanBe) => nameOfItem(x, session.lang, t);
const words = (place: FiledPlace, x: FiledCanBe, of = '') => {
  // Not where it is, but which figure it had.
  if (x.in22 && place !== 'open')
    return dongText(dongOf(place === 'own' ? x.in22.filed : x.in22.shown));
  return t(`vatFiled.place.${place}`, { period: name(of || x.period) });
};
const saidWords = (x: FiledCanBe) => {
  const o = saidOf(x);
  if (!o?.at) return words('none', x);
  return o.at === 'unrecorded'
    ? t('vatFiled.place.unrecordedIn', { period: name(o.period) })
    : words(o.at, x);
};
const optionsOf = (x: FiledCanBe): FiledPlace[] => [
  ...(x.places?.can ?? []),
  ...(answered(x) ? (['open'] as const) : []),
];
const needsPeriod = (x: FiledCanBe) =>
  at[keyOf(x)] === 'unrecorded' && !by[keyOf(x)];

async function focusOn(selector: string) {
  await nextTick();
  if (typeof document === 'undefined') return;
  document
    .getElementById(id.value)
    ?.querySelector<HTMLElement>(selector)
    ?.focus();
}
const firstOf = (is22: boolean) =>
  is22 ? '[data-group=in22] select' : 'select';
async function begin(at22 = false) {
  for (const k of Object.keys(at)) delete at[k];
  for (const k of Object.keys(by)) delete by[k];
  all.value = tried.value = false;
  error.value = '';
  open.value = true;
  await focusOn(firstOf(at22));
}
async function askNow() {
  if (!props.ask) return;
  const is22 = props.ask === '22';
  const has = is22 ? of22.value.length : sales.value.length;
  // Open already: what was chosen there and not saved yet stays.
  if (props.owner && has && open.value) await focusOn(firstOf(is22));
  else if (props.owner && has) await begin(is22);
  emit('asked');
}
onMounted(askNow);
watch(() => props.ask, askNow);
async function cancel() {
  open.value = false;
  await focusOn('button');
}
async function save() {
  if (saving.value) return;
  tried.value = true;
  error.value = '';
  const its = items.value.filter(chosen);
  if (!its.length) {
    error.value = t('vatFiled.place.nothing');
    return focusOn('select');
  }
  if (its.some(needsPeriod)) return focusOn('[aria-invalid=true]');
  saving.value = true;
  try {
    await api.setApprovalSettings(token(), {
      vatAnswered: {
        period: props.page.period,
        places: its.map((x) => {
          const place = at[keyOf(x)] as FiledPlace;
          const { of, period, way } = x;
          return {
            ...{ of, period, way, at: place },
            ...(place === 'unrecorded' ? { in: by[keyOf(x)] } : {}),
          };
        }),
      },
      ...ownerAct(session.name, t('vatFiled.reason')),
    });
    open.value = false;
    emit('saved');
  } catch (err) {
    const reason = (err as { details?: { reason?: string } }).details?.reason;
    error.value = handleError(err);
    if (reason === 'ANSWER_NOT_KNOWN') emit('changed');
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <component
    :is="open ? 'form' : 'div'"
    v-if="items.length && (owner || said.length)"
    :id="id"
    class="space-y-3 border-t border-border pt-3"
    novalidate
    data-test="vat-filed-places"
    @submit.prevent="save"
  >
    <h3 class="text-sm font-semibold">
      {{
        t(
          !onlyBelow
            ? 'vatFiled.place.title'
            : sales.length
            ? 'vatFiled.place.titleBelow'
            : 'vatFiled.place.title22'
        )
      }}
    </h3>
    <template v-if="open">
      <HelpText v-if="sales.length" data-test="vat-filed-place-below">{{
        t('vatFiled.place.helpBelow')
      }}</HelpText>
      <HelpText v-if="!onlyBelow">{{ t('vatFiled.place.help') }}</HelpText>
      <template v-for="g in groups" :key="String(g.is22)">
        <template v-if="g.is22">
          <h4
            v-if="others.length"
            class="border-t border-border pt-3 text-sm font-semibold"
            data-test="vat-filed-place-title22"
          >
            {{ t('vatFiled.place.title22') }}
          </h4>
          <HelpText data-test="vat-filed-place-help22">{{
            t('vatFiled.place.help22')
          }}</HelpText>
        </template>
        <ul class="space-y-4" :data-group="g.is22 ? 'in22' : 'others'">
          <li
            v-for="x in g.items"
            :key="keyOf(x)"
            class="grid items-start gap-x-4 gap-y-2 text-sm sm:grid-cols-2"
            data-test="vat-filed-place"
            :data-of="x.of"
          >
            <div class="min-w-0 space-y-1">
              <p class="wrap-anywhere font-medium">{{ nameOf(x) }}</p>
              <p v-if="!x.in22" class="tabular-nums text-text-muted">
                {{
                  t('vatFiled.for.vat', { amount: dongText(dongOf(x.most)) })
                }}
              </p>
              <p v-if="answered(x)" class="text-text-muted">
                {{ t('vatFiled.place.said', { place: saidWords(x) }) }}
              </p>
            </div>
            <div class="min-w-0 space-y-2">
              <Label :for="`${id}-${keyOf(x)}`">{{
                t(x.in22 ? 'vatFiled.place.which22' : 'vatFiled.place.which')
              }}</Label>
              <Select
                :id="`${id}-${keyOf(x)}`"
                class="w-full"
                :model-value="at[keyOf(x)] ?? ''"
                data-test="vat-filed-place-at"
                @update:model-value="at[keyOf(x)] = $event"
              >
                <option value="">{{ t('vatFiled.place.choose') }}</option>
                <option v-for="o in optionsOf(x)" :key="o" :value="o">
                  {{ words(o, x) }}
                </option>
              </Select>
              <template v-if="at[keyOf(x)] === 'unrecorded'">
                <Label :for="`${id}-${keyOf(x)}-in`">{{
                  t('vatFiled.place.period')
                }}</Label>
                <Select
                  :id="`${id}-${keyOf(x)}-in`"
                  class="w-full"
                  :model-value="by[keyOf(x)] ?? ''"
                  :aria-invalid="tried && needsPeriod(x) ? 'true' : undefined"
                  data-test="vat-filed-place-in"
                  @update:model-value="by[keyOf(x)] = $event"
                >
                  <option value="">{{ t('vatFiled.place.choose') }}</option>
                  <option v-for="p in x.places?.unrecorded" :key="p" :value="p">
                    {{ name(p) }}
                  </option>
                </Select>
                <FieldError v-if="tried && needsPeriod(x)" field="vatFiled">{{
                  t('vatFiled.place.periodNeeded')
                }}</FieldError>
              </template>
            </div>
          </li>
        </ul>
        <Button
          v-if="!g.is22 && others.length > shown.length"
          type="button"
          variant="outline"
          size="sm"
          data-test="vat-filed-place-all"
          @click="all = true"
          >{{ t('vatFiled.for.all', { count: others.length }) }}</Button
        >
      </template>
      <Alert v-if="error" tone="error" data-test="vat-filed-place-error">{{
        error
      }}</Alert>
      <div class="flex flex-wrap gap-2">
        <Button
          type="submit"
          :loading="saving"
          data-test="vat-filed-place-save"
          >{{ t('vatFiled.for.save') }}</Button
        >
        <Button
          type="button"
          variant="outline"
          data-test="vat-filed-place-cancel"
          @click="cancel"
          >{{ t('householdTax.cancel') }}</Button
        >
      </div>
    </template>
    <template v-else>
      <ul v-if="said.length" class="space-y-1 text-sm">
        <li
          v-for="x in said"
          :key="keyOf(x)"
          class="wrap-anywhere"
          data-test="vat-filed-place-said"
        >
          {{ nameOf(x) }}: {{ saidWords(x) }}
        </li>
      </ul>
      <Button
        v-if="owner"
        variant="outline"
        size="sm"
        data-test="vat-filed-places-open"
        @click="begin()"
        >{{
          t(
            onlyBelow && !sales.length
              ? 'vatFiled.place.button22'
              : 'vatFiled.place.button'
          )
        }}</Button
      >
    </template>
  </component>
</template>
