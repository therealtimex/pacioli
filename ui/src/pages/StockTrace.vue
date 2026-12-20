<script setup lang="ts">
/**
 * r27 (#20, master c7f83aff): where a batch or a serial number is as at a
 * date, from the stock ledger, and its movements; or an item's batches and
 * serial numbers (GET /api/view/batch, /serial, /item-batches,
 * /item-serials). What is looked up and the date are in the address
 * (?batch= | ?serial= | ?item=, &asOf=). The view's figures only. An
 * unknown name or a date the view refuses is said at its field.
 *
 * Task ga7 (G3 area 8, issue 164): the Report template. PageHeader; the
 * lookup (what, its name, As at, Find) as one FilterBar form, open narrow
 * until something is looked up (the form is the page's way in); before a
 * lookup, StateBlock's empty state asks for one. A serial whose status
 * disagrees is an attention in its card. Movements: Pager 50 (Product/UX
 * ga7 Q5), cards up to 639 px (the base sweep had them off the side at
 * 480).
 */
import WholeText from '../components/WholeText.vue';
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  TRACE_KINDS,
  serialStatusKey,
  type BatchWhereView,
  type ItemBatchesView,
  type ItemSerialsView,
  type SerialWhereView,
  type TraceKind,
  type TraceMovement,
} from '../lib/stock';
import { refusalFocus, sameQuery, viewFieldIssues } from '../lib/fieldRefusal';
import { documentTypeName } from '../lib/docTypes';
import { t } from '../lib/session';
import { plain } from '../lib/ownerWords';
import { amt, day, isIsoDate, num, today } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import { errorWords } from '../lib/pageState';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { LEDGER_PAGE_SIZE, reportState } from '../lib/reportPage';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import Select from '../components/ui/Select.vue';
import StateBlock from '../components/ui/StateBlock.vue';

usePageTitle(() => t('stock.trace.title'));
const route = useRoute();
const router = useRouter();
const q = (k: string) =>
  typeof route.query[k] === 'string' ? (route.query[k] as string).trim() : '';
/** What the address asks for: the first of batch, serial, item given. */
const asked = computed<{ kind: TraceKind; value: string } | null>(() => {
  for (const kind of ['batch', 'serial', 'item'] as const)
    if (q(kind)) return { kind, value: q(kind) };
  return null;
});
const asOf = computed(() => q('asOf') || today());
const form = ref({
  kind: asked.value?.kind ?? ('item' as TraceKind),
  value: asked.value?.value ?? '',
  asOf: asOf.value,
});
watch(
  () => route.query,
  () =>
    (form.value = {
      kind: asked.value?.kind ?? form.value.kind,
      value: asked.value?.value ?? '',
      asOf: asOf.value,
    })
);
function apply() {
  const f = form.value;
  const query = {
    [f.kind]: f.value.trim() || undefined,
    asOf: f.asOf || undefined,
  };
  // Task vf1: a refusal of what the owner applied takes focus to its field.
  refusedFocus.applied(sameQuery(route.query, query));
  void router.replace({ query });
  // Product/UX ga7 ask 2 S4-3: Find with nothing typed: to the name field,
  // where the empty state says to type.
  if (!query[f.kind]) focusFirstFilter('trace-value');
}
/** Clear: nothing looked up, today, at once. */
function clear() {
  void router.replace({ query: {} });
  focusFirstFilter('trace-kind');
}
/** What is set: a name looked up, a date other than today. */
const active = computed(
  () => (asked.value ? 1 : 0) + (q('asOf') && q('asOf') !== today() ? 1 : 0)
);
/** A link to look up a batch or a serial number here. */
const traceTo = (kind: TraceKind, value: string) => ({
  name: 'stock-trace',
  query: { [kind]: value, asOf: asOf.value },
});

/** The view's refusals, by field: the name looked up, or the date. */
const fieldErrors = ref<Record<string, string>>({});
const refusedFocus = refusalFocus(
  { asOf: 'trace-as-of', value: 'trace-value' },
  fieldErrors
);
type Found =
  | { kind: 'batch'; batch: BatchWhereView }
  | { kind: 'serial'; serial: SerialWhereView }
  | { kind: 'item'; batches: ItemBatchesView; serials: ItemSerialsView };

const found = useLoad<Found | null>(async () => {
  fieldErrors.value = {};
  const moveFocus = refusedFocus.take();
  const a = asked.value;
  if (!a) return null;
  const tk = token();
  try {
    if (a.kind === 'batch') {
      const out = await api.view<{ batch: BatchWhereView }>(tk, 'batch', {
        batch: a.value,
        asOf: asOf.value,
      });
      return { kind: 'batch', batch: out.batch };
    }
    if (a.kind === 'serial') {
      const out = await api.view<{ serial: SerialWhereView }>(tk, 'serial', {
        serialNumber: a.value,
        asOf: asOf.value,
      });
      return { kind: 'serial', serial: out.serial };
    }
    const [b, s] = await Promise.all([
      api.view<{ itemBatches: ItemBatchesView }>(tk, 'item-batches', {
        item: a.value,
        asOf: asOf.value,
      }),
      api.view<{ itemSerials: ItemSerialsView }>(tk, 'item-serials', {
        item: a.value,
        asOf: asOf.value,
      }),
    ]);
    return { kind: 'item', batches: b.itemBatches, serials: s.itemSerials };
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      fieldErrors.value = { value: t('stock.trace.notFound', { value: a.value }) };
      if (moveFocus) refusedFocus.focus();
      return null;
    }
    const issues = viewFieldIssues(err);
    if (!issues) throw err;
    fieldErrors.value = issues.asOf
      ? { asOf: issues.asOf }
      : { value: Object.values(issues)[0] };
    if (moveFocus) refusedFocus.focus();
    return null;
  }
});
onMounted(found.load);
// A new page of movements is the list's own: only a new lookup or date
// reads again (verifier ga7 v2 must 1).
watch(
  () => JSON.stringify(withoutPage(route.query)),
  () => void found.load()
);

const docTo = (m: TraceMovement) => ({
  name: 'document',
  params: { schemaName: m.referenceType, name: m.referenceName },
});
const serialWords = (s: string | null) => {
  const k = serialStatusKey(s);
  return k ? t(k) : s ?? '';
};
/** A batch's or serial number's movements, oldest first (null: an item). */
const moves = computed<TraceMovement[] | null>(() => {
  const f = found.data.value;
  if (f?.kind === 'batch') return f.batch.movements;
  if (f?.kind === 'serial') return f.serial.movements;
  return null;
});
const refused = computed(() => Object.keys(fieldErrors.value).length > 0);
/** Before a lookup: the empty state asks for one. */
const block = computed(() =>
  asked.value
    ? reportState({ data: found.data.value, error: found.error.value })
    : 'empty'
);
const {
  page,
  shown: movesShown,
  total: movesTotal,
} = useListPage(() => moves.value ?? [], '#trace-movements', LEDGER_PAGE_SIZE);
const movesOffset = computed(() => (page.value - 1) * LEDGER_PAGE_SIZE);
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
/**
 * Task ga7: a date that isn't a whole date is said by its DateField (the
 * form it wants, Product/UX w1212 S2-1: one message), as soon as it is
 * fully typed; the view's refusal of it is then not said again. Shorter
 * (2026-6-30), DateField says nothing until it is left, so the page does.
 */
const dateSaysIt = (v: string) => v.length >= 10 && !isIsoDate(v);
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="stock-trace">
    <PageHeader
      :title="t('stock.trace.title')"
      :intro="t(plain('stock.trace.intro'))"
    />
    <form data-test="trace-form" novalidate @submit.prevent="apply">
      <!-- Narrow, open until something is looked up: the form is the
           page's way in. -->
      <FilterBar
        :active="active"
        id-base="trace-filters"
        :expanded="!asked || refused"
        @clear="clear"
      >
        <div class="space-y-1">
          <Label for="trace-kind">{{ t('stock.trace.kind') }}</Label>
          <Select
            id="trace-kind"
            v-model="form.kind"
            size="sm"
            data-test="trace-kind"
          >
            <option v-for="k in TRACE_KINDS" :key="k" :value="k">
              {{ t(`stock.trace.kind.${k}`) }}
            </option>
          </Select>
        </div>
        <div class="space-y-1" data-field="value">
          <Label for="trace-value">{{
            t(`stock.trace.kind.${form.kind}`)
          }}</Label>
          <Input
            id="trace-value"
            v-model="form.value"
            size="sm"
            autocomplete="off"
            :aria-invalid="!!fieldErrors.value"
            data-test="trace-value"
          />
          <FieldError v-if="fieldErrors.value" field="value">{{
            fieldErrors.value
          }}</FieldError>
        </div>
        <div class="space-y-1" data-field="asOf">
          <Label for="trace-as-of">{{ t('assets.asOf') }}</Label>
          <DateField
            id="trace-as-of"
            v-model="form.asOf"
            size="sm"
            :aria-invalid="fieldErrors.asOf ? 'true' : undefined"
            data-test="trace-as-of"
          />
          <FieldError
            v-if="fieldErrors.asOf && !dateSaysIt(asOf)"
            field="asOf"
            >{{ fieldErrors.asOf }}</FieldError
          >
        </div>
        <Button
          variant="outline"
          size="sm"
          type="submit"
          data-test="trace-find"
          >{{ t('stock.trace.find') }}</Button
        >
      </FilterBar>
    </form>

    <StateBlock
      v-if="!refused"
      :state="block"
      :rows="4"
      :error="errorWords(found.error.value)"
      retry-focus="block"
      @retry="found.load"
    >
      <template #empty>
        <span data-test="trace-ask">{{ t('stock.trace.ask') }}</span>
      </template>
      <div class="space-y-4">
        <!-- A batch: where it is, then how it moved. -->
        <template v-if="found.data.value?.kind === 'batch'">
          <Card class="p-4 sm:p-6 space-y-3" data-test="trace-batch">
            <h2 class="font-semibold text-lg">
              {{ t('stock.trace.kind.batch') }}{{ ' '
              }}<span class="id">{{ found.data.value.batch.batch }}</span>
            </h2>
            <dl class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div v-if="found.data.value.batch.item" class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('doc.col.item') }}:
                </dt>
                <dd class="break-words">{{ found.data.value.batch.item }}</dd>
              </div>
              <div
                v-if="found.data.value.batch.manufactureDate"
                class="flex gap-2"
              >
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('stock.trace.made') }}:
                </dt>
                <dd class="tnum">
                  {{ day(found.data.value.batch.manufactureDate) }}
                </dd>
              </div>
              <div v-if="found.data.value.batch.expiryDate" class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('stock.trace.expires') }}:
                </dt>
                <dd class="tnum" data-test="trace-expiry">
                  {{ day(found.data.value.batch.expiryDate) }}
                </dd>
              </div>
            </dl>
            <h3 class="font-semibold">
              <WholeText
                :text="
                  t('stock.trace.where', {
                    date: day(found.data.value.batch.asOf),
                  })
                "
              />
            </h3>
            <p
              v-if="!found.data.value.batch.locations.length"
              class="text-text-muted"
              data-test="trace-none-here"
            >
              <WholeText
                :text="
                  t('stock.trace.noneHere', {
                    date: day(found.data.value.batch.asOf),
                  })
                "
              />
            </p>
            <div v-else class="overflow-x-auto">
              <table
                class="tbl tbl-cards"
                role="table"
                data-test="trace-locations"
              >
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">{{ t('stock.col.location') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('doc.col.quantity') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('stock.col.value') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="l in found.data.value.batch.locations"
                    :key="l.location"
                    role="row"
                    :data-location="l.location"
                    data-test="trace-location"
                  >
                    <td role="cell" class="break-words">{{ l.location }}</td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('doc.col.quantity')"
                    >
                      {{ num(l.quantity) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('stock.col.value')"
                    >
                      {{ amt(l.value) }}
                    </td>
                  </tr>
                  <tr
                    role="row"
                    class="font-semibold bg-surface-subtle"
                    data-test="trace-total"
                  >
                    <td role="cell">{{ t('stock.total') }}</td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('doc.col.quantity')"
                    >
                      {{ num(found.data.value.batch.quantity) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('stock.col.value')"
                    >
                      {{ amt(found.data.value.batch.value) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </template>

        <!-- A serial number: where it is, its status, then how it moved. -->
        <template v-if="found.data.value?.kind === 'serial'">
          <Card class="p-4 sm:p-6 space-y-3" data-test="trace-serial">
            <h2 class="font-semibold text-lg">
              {{ t('stock.trace.kind.serial') }}{{ ' '
              }}<span class="id">{{
                found.data.value.serial.serialNumber
              }}</span>
            </h2>
            <dl class="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
              <div v-if="found.data.value.serial.item" class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('doc.col.item') }}:
                </dt>
                <dd class="break-words">{{ found.data.value.serial.item }}</dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  {{ t('stock.trace.status') }}:
                </dt>
                <dd data-test="trace-serial-status">
                  {{ serialWords(found.data.value.serial.status) }}
                </dd>
              </div>
              <div class="flex gap-2">
                <dt class="text-text-muted flex-shrink-0">
                  <WholeText
                    :text="
                      t('stock.trace.where', {
                        date: day(found.data.value.serial.asOf),
                      })
                    "
                  />:
                </dt>
                <dd class="break-words" data-test="trace-serial-where">
                  {{
                    found.data.value.serial.inStock &&
                    found.data.value.serial.location
                      ? found.data.value.serial.location
                      : t('stock.trace.notInStock')
                  }}
                </dd>
              </div>
            </dl>
            <Notice
              v-if="!found.data.value.serial.consistent"
              level="attention"
              data-test="trace-inconsistent"
              >{{
                t('stock.trace.inconsistent', {
                  status: serialWords(found.data.value.serial.status),
                })
              }}</Notice
            >
          </Card>
        </template>

        <!-- Either: its movements, oldest first, each with its document. -->
        <Card
          v-if="moves"
          id="trace-movements"
          class="p-4 sm:p-6 space-y-2"
          tabindex="-1"
          data-test="trace-movements"
        >
          <h2 class="font-semibold text-lg">
            {{ t('stock.trace.movements') }}
          </h2>
          <p v-if="!moves.length" class="text-text-muted">
            {{ t('stock.trace.noMovements') }}
          </p>
          <div v-else class="overflow-x-auto">
            <table class="tbl tbl-cards tbl-cards-wide" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('stock.col.date') }}</th>
                  <th role="columnheader">{{ t('stock.trace.document') }}</th>
                  <th role="columnheader">{{ t('stock.col.location') }}</th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.quantity') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('stock.col.valueChange') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(m, i) in movesShown"
                  :key="movesOffset + i"
                  role="row"
                  data-test="trace-movement"
                >
                  <td role="cell" class="tnum whitespace-nowrap">
                    {{ day(m.date) }}
                  </td>
                  <td role="cell" :data-label="t('stock.trace.document')">
                    <router-link :to="docTo(m)" class="link"
                      >{{ documentTypeName(t, m.referenceType) }}{{ ' '
                      }}<span class="id whitespace-nowrap">{{
                        m.referenceName
                      }}</span></router-link
                    >
                  </td>
                  <td
                    role="cell"
                    class="break-words"
                    :data-label="t('stock.col.location')"
                  >
                    {{ m.location }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('doc.col.quantity')"
                  >
                    {{ signed(m.quantity) }}
                  </td>
                  <td
                    role="cell"
                    class="num"
                    :data-label="t('stock.col.valueChange')"
                  >
                    {{ amt(m.value) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <Pager
            v-if="moves.length"
            :total="movesTotal"
            :page="page"
            :page-size="LEDGER_PAGE_SIZE"
          />
        </Card>

        <!-- An item: its batches, then its serial numbers. -->
        <template v-if="found.data.value?.kind === 'item'">
          <Card class="p-4 sm:p-6 space-y-2" data-test="trace-item-batches">
            <h2 class="font-semibold text-lg">
              {{ t('stock.trace.batches') }}
            </h2>
            <p
              v-if="!found.data.value.batches.batches.length"
              class="text-text-muted"
            >
              {{ t('stock.trace.noBatches') }}
            </p>
            <div v-else class="overflow-x-auto">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">
                      {{ t('stock.trace.kind.batch') }}
                    </th>
                    <th role="columnheader">{{ t('stock.trace.expires') }}</th>
                    <th class="num" role="columnheader">
                      {{ t('doc.col.quantity') }}
                    </th>
                    <th class="num" role="columnheader">
                      {{ t('stock.col.value') }}
                    </th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="b in found.data.value.batches.batches"
                    :key="b.batch"
                    role="row"
                    :data-batch="b.batch"
                    data-test="trace-item-batch"
                  >
                    <td role="cell">
                      <router-link
                        :to="traceTo('batch', b.batch)"
                        class="link id break-all"
                        >{{ b.batch }}</router-link
                      >
                    </td>
                    <td
                      role="cell"
                      class="tnum"
                      :class="{ 'cell-none': !b.expiryDate }"
                      :data-label="t('stock.trace.expires')"
                    >
                      {{ b.expiryDate ? day(b.expiryDate) : '' }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('doc.col.quantity')"
                    >
                      {{ num(b.quantity) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('stock.col.value')"
                    >
                      {{ amt(b.value) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
          <Card class="p-4 sm:p-6 space-y-2" data-test="trace-item-serials">
            <h2 class="font-semibold text-lg">
              {{
                t('stock.trace.serials', {
                  inStock: found.data.value.serials.inStock,
                })
              }}
            </h2>
            <p
              v-if="!found.data.value.serials.serialNumbers.length"
              class="text-text-muted"
            >
              {{ t('stock.trace.noSerials') }}
            </p>
            <div v-else class="overflow-x-auto">
              <table class="tbl tbl-cards" role="table">
                <thead role="rowgroup">
                  <tr role="row">
                    <th role="columnheader">
                      {{ t('stock.trace.kind.serial') }}
                    </th>
                    <th role="columnheader">{{ t('stock.trace.status') }}</th>
                    <th role="columnheader">{{ t('stock.col.location') }}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup">
                  <tr
                    v-for="s in found.data.value.serials.serialNumbers"
                    :key="s.serialNumber"
                    role="row"
                    :data-serial="s.serialNumber"
                    data-test="trace-item-serial"
                  >
                    <td role="cell">
                      <router-link
                        :to="traceTo('serial', s.serialNumber)"
                        class="link id break-all"
                        >{{ s.serialNumber }}</router-link
                      >
                    </td>
                    <td role="cell" :data-label="t('stock.trace.status')">
                      {{ serialWords(s.status) }}{{ ' '
                      }}<Badge
                        v-if="!s.consistent"
                        variant="warning"
                        data-test="trace-serial-inconsistent"
                        >⚠ {{ t('stock.trace.disagree') }}</Badge
                      >
                    </td>
                    <td
                      role="cell"
                      class="break-words"
                      :data-label="t('stock.col.location')"
                    >
                      {{
                        s.inStock && s.location
                          ? s.location
                          : t('stock.trace.notInStock')
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>
        </template>
      </div>
    </StateBlock>
  </main>
</template>
