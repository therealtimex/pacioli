<script setup lang="ts">
/**
 * ui r186 (issue 104 P6, core r138; Product/UX words-r186 and r186b): a
 * homeowners' or condo association's units, each with its share, area,
 * whether it counts toward the homes test (by the kind of association),
 * and its owner on the day (GET /api/view/property-units). Each unit opens
 * its ledger (UnitLedger.vue).
 *
 * The owner adds a unit, or records a change of a unit's owner from a
 * date (POST /api/approvals/property-units): owner only, with a reason,
 * audited; it posts nothing. A refusal is said at its field and what was
 * typed stays.
 *
 * ui r189 (core r140; Product/UX words-r186f): the owner withdraws a
 * unit's latest owner change ("Withdraw the latest change"): the page
 * says what it will withdraw, who owns it from that date after, and the
 * posted invoices that still bill them (from the unit's ledger), then
 * what was done, in the session's words. The withdrawn change stays in the
 * unit's history (its ledger page).
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (Add a
 * unit for the owner, which takes focus to the add form's name, as ga5's
 * cashiers; Refresh); not an association a note in the list's place; the
 * kind not set and shares that don't add up attentions above the table;
 * "Show disabled units" in a FilterBar; the units in StateBlock, none its
 * empty state; a Pager of 25 with its count. The owner's three forms are
 * unchanged.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ApiError } from '../lib/api';
import {
  areaOk,
  areaShown,
  homeColumnKey,
  shareOk,
  sharesTotalOff,
  showsArea,
  unitRefusal,
  withdrawDoneWords,
  withdrawPreview,
  withdrawPreviewWords,
  type PropertyUnitsAnswer,
  type UnitLedgerAnswer,
} from '../lib/association';
import { ownerAct } from '../lib/companies';
import { focusAfter } from '../lib/focusHeading';
import { focusFirstFilter, useListPage, withoutPage } from '../lib/listPage';
import { errorWords } from '../lib/pageState';
import { isIsoDate } from '../lib/format';
import { isOwnerSignIn, session, t, tn } from '../lib/session';
import { api, handleError, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import FilterBar from '../components/ui/FilterBar.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import Pager from '../components/ui/Pager.vue';
import StateBlock from '../components/ui/StateBlock.vue';
import Badge from '../components/ui/Badge.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import DateField from '../components/ui/DateField.vue';
import FieldError from '../components/ui/FieldError.vue';
import HelpText from '../components/ui/HelpText.vue';
import Input from '../components/ui/Input.vue';
import Label from '../components/ui/Label.vue';
import Select from '../components/ui/Select.vue';
import Textarea from '../components/ui/Textarea.vue';

usePageTitle(() => t('propUnits.title'));
const route = useRoute();
const router = useRouter();

const showDisabled = computed(() => route.query.disabled === '1');
function setShowDisabled(on: boolean) {
  void router.replace({
    query: { ...withoutPage(route.query), disabled: on ? '1' : undefined },
  });
}

/** Refused as not an association: said in words, not as an error. */
const notAssociation = ref(false);
const list = useLoad<PropertyUnitsAnswer | null>(async () => {
  notAssociation.value = false;
  try {
    return (
      await api.view<{ propertyUnits: PropertyUnitsAnswer }>(
        token(),
        'property-units',
        { includeDisabled: showDisabled.value ? 'true' : undefined }
      )
    ).propertyUnits;
  } catch (err) {
    if (
      err instanceof ApiError &&
      (err.details as { reason?: unknown } | null)?.reason ===
        'NOT_AN_ASSOCIATION'
    ) {
      notAssociation.value = true;
      return null;
    }
    throw err;
  }
});
onMounted(list.load);
watch(showDisabled, () => void list.load({ keep: true }));

const data = computed(() => list.data.value ?? null);
const kind = computed(() => data.value?.associationKind ?? null);
const units = computed(() => data.value?.units ?? []);
const { page, shown, total } = useListPage(() => units.value, '#units-table');
/** StateBlock's state: a failure, still loading, none, or the units. */
const block = computed(() => {
  if (list.error.value) return 'error';
  if (!data.value) return 'loading';
  return units.value.length ? 'ready' : 'empty';
});
function clearDisabled() {
  setShowDisabled(false);
  focusFirstFilter('units-show-disabled');
}
/** The header's Add a unit: to the add form's first field. */
const toAdd = () => void focusAfter('#unit-add-name');
const sharesOff = computed(() =>
  data.value ? sharesTotalOff(data.value) : null
);
const owner = computed(() => isOwnerSignIn());

/* ---------------- The owner's forms ---------------- */

/** "Used as a home" / "Zoned residential", in a sentence (en lower-cased). */
const homeWords = computed(() => t(homeColumnKey(kind.value)));

type Field = 'name' | 'share' | 'area' | 'party' | 'from' | 'unit' | 'reason';

const add = ref({
  name: '',
  share: '',
  area: '',
  residential: true,
  party: '',
  from: '',
  reason: '',
});
const addErrors = ref<Partial<Record<Field, string>>>({});
const addRefused = ref('');
const addDone = ref('');
const adding = ref(false);

function checkAdd(): Partial<Record<Field, string>> {
  const a = add.value;
  const e: Partial<Record<Field, string>> = {};
  if (!a.name.trim()) e.name = t('propUnits.add.nameMissing');
  if (!shareOk(a.share)) e.share = t('propUnits.refused.share');
  if (showsArea(kind.value) && !areaOk(a.area))
    e.area = t('propUnits.add.areaBad');
  if (a.party.trim() && !isIsoDate(a.from))
    e.from = t('propUnits.add.fromMissing');
  if (!a.party.trim() && a.from) e.party = t('propUnits.add.partyMissing');
  if (!a.reason.trim()) e.reason = t('decide.needReason');
  return e;
}

async function saveAdd() {
  addRefused.value = '';
  addDone.value = '';
  addErrors.value = checkAdd();
  const first = Object.keys(addErrors.value)[0];
  if (first) return focusAfter(`#unit-add-${first}`);
  const a = add.value;
  const name = a.name.trim();
  adding.value = true;
  try {
    await api.propertyUnit(token(), {
      action: 'create',
      name,
      ...(a.share.trim() ? { share: a.share.trim() } : {}),
      ...(showsArea(kind.value) && a.area.trim()
        ? { area: a.area.trim() }
        : {}),
      residential: a.residential,
      ...(a.party.trim()
        ? { unitOwner: { party: a.party.trim(), fromDate: a.from } }
        : {}),
      ...ownerAct(session.name, a.reason),
    });
    addDone.value = t('propUnits.add.done', { unit: name });
    add.value = {
      name: '',
      share: '',
      area: '',
      residential: true,
      party: '',
      from: '',
      reason: '',
    };
    await list.load({ keep: true });
    await focusAfter('[data-test="unit-add-done"]');
  } catch (err) {
    const r = unitRefusal(
      err,
      'add',
      { unit: name, party: a.party.trim() },
      t,
      units.value
    );
    if (r?.field) {
      addErrors.value = { [r.field]: r.words };
      await focusAfter(`#unit-add-${r.field}`);
    } else {
      addRefused.value = r?.words ?? handleError(err);
      await focusAfter('[data-test="unit-add-refused"]');
    }
  } finally {
    adding.value = false;
  }
}

const change = ref({ unit: '', party: '', from: '', reason: '' });
const changeErrors = ref<Partial<Record<Field, string>>>({});
const changeRefused = ref('');
const changeDone = ref('');
const changing = ref(false);

function checkChange(): Partial<Record<Field, string>> {
  const c = change.value;
  const e: Partial<Record<Field, string>> = {};
  if (!c.unit) e.unit = t('propUnits.owner.unitMissing');
  if (!c.party.trim()) e.party = t('propUnits.add.partyMissing');
  if (!isIsoDate(c.from)) e.from = t('propUnits.add.fromMissing');
  if (!c.reason.trim()) e.reason = t('decide.needReason');
  return e;
}

async function saveChange() {
  changeRefused.value = '';
  changeDone.value = '';
  changeErrors.value = checkChange();
  const first = Object.keys(changeErrors.value)[0];
  if (first) return focusAfter(`#unit-owner-${first}`);
  const c = change.value;
  const party = c.party.trim();
  changing.value = true;
  try {
    await api.propertyUnit(token(), {
      action: 'owner',
      unit: c.unit,
      party,
      fromDate: c.from,
      ...ownerAct(session.name, c.reason),
    });
    changeDone.value = t('propUnits.owner.done', {
      unit: c.unit,
      date: c.from,
      party,
    });
    change.value = { unit: '', party: '', from: '', reason: '' };
    await list.load({ keep: true });
    await focusAfter('[data-test="unit-owner-done"]');
  } catch (err) {
    const r = unitRefusal(
      err,
      'owner',
      { unit: c.unit, party, date: c.from },
      t,
      units.value
    );
    if (r?.field) {
      changeErrors.value = { [r.field]: r.words };
      await focusAfter(`#unit-owner-${r.field}`);
    } else {
      changeRefused.value = r?.words ?? handleError(err);
      await focusAfter('[data-test="unit-owner-refused"]');
    }
  } finally {
    changing.value = false;
  }
}

/* ---------------- Withdraw the latest change (ui r189) ---------------- */

const withdraw = ref({ unit: '', reason: '' });
const withdrawErrors = ref<Partial<Record<Field, string>>>({});
const withdrawRefused = ref('');
const withdrawDone = ref('');
const withdrawing = ref(false);
/** The chosen unit's ledger lines, for the invoices still billing (W3). */
const withdrawLines = ref<UnitLedgerAnswer['lines']>([]);
watch(
  () => withdraw.value.unit,
  async (u) => {
    withdrawLines.value = [];
    if (!u) return;
    try {
      const out = await api.view<{ unitLedger: UnitLedgerAnswer }>(
        token(),
        'unit-ledger',
        { unit: u }
      );
      // Still the unit asked for.
      if (withdraw.value.unit === u) withdrawLines.value = out.unitLedger.lines;
    } catch {
      // Without the ledger the page can't tell beforehand: W7 says it after.
    }
  }
);
const preview = computed(() => {
  const u = units.value.find((x) => x.name === withdraw.value.unit);
  return u ? withdrawPreview(u, withdrawLines.value) : null;
});
const previewWords = computed(() => {
  if (!withdraw.value.unit) return '';
  return preview.value
    ? withdrawPreviewWords(preview.value, t)
    : t('propUnits.withdraw.none', { unit: withdraw.value.unit });
});

async function saveWithdraw() {
  withdrawRefused.value = '';
  withdrawDone.value = '';
  const w = withdraw.value;
  const e: Partial<Record<Field, string>> = {};
  if (!w.unit) e.unit = t('propUnits.owner.unitMissing');
  if (!w.reason.trim()) e.reason = t('decide.needReason');
  withdrawErrors.value = e;
  const first = Object.keys(e)[0];
  if (first) return focusAfter(`#unit-withdraw-${first}`);
  // Nothing to withdraw (W4): said above, not sent.
  if (!preview.value) return;
  const unit = w.unit;
  withdrawing.value = true;
  try {
    const out = await api.propertyUnit(token(), {
      action: 'withdraw',
      unit,
      ...ownerAct(session.name, w.reason),
    });
    withdrawDone.value = out.withdrawn
      ? withdrawDoneWords(
          {
            unit: out.unit,
            withdrawn: out.withdrawn,
            billedInvoices: out.billedInvoices ?? [],
          },
          unit,
          t
        )
      : '';
    withdraw.value = { unit: '', reason: '' };
    await list.load({ keep: true });
    await focusAfter('[data-test="unit-withdraw-done"]');
  } catch (err) {
    const r = unitRefusal(err, 'withdraw', { unit }, t, units.value);
    withdrawRefused.value = r?.words ?? handleError(err);
    if (r) await list.load({ keep: true });
    await focusAfter('[data-test="unit-withdraw-refused"]');
  } finally {
    withdrawing.value = false;
  }
}

/** A field's describedby: its help, and its error when there is one. */
const described = (
  base: string,
  errors: Partial<Record<Field, string>>,
  f: Field,
  help = true
) =>
  [help ? `${base}-${f}-help` : '', errors[f] ? `${base}-${f}-error` : '']
    .filter(Boolean)
    .join(' ') || undefined;
</script>

<template>
  <main class="p-3 sm:p-6 space-y-4" data-test="units">
    <PageHeader :title="t('propUnits.title')">
      <template #actions>
        <Button
          v-if="owner && data"
          variant="outline"
          data-test="units-add-jump"
          @click="toAdd"
          >{{ t('propUnits.add.title') }}</Button
        >
        <Button
          variant="ghost"
          :aria-busy="list.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="list.load({ keep: true })"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <Notice
      v-if="notAssociation"
      level="note"
      data-test="units-not-association"
      >{{ t('propUnits.refused.notAssociation') }}</Notice
    >

    <template v-else>
      <template v-if="data">
        <Notice v-if="!kind" level="attention" data-test="units-no-kind">
          {{ t(owner ? 'propUnits.noKind' : 'propUnits.noKindViewer') }}
          <router-link
            v-if="owner"
            :to="{ name: 'settings', query: { focus: 'association' } }"
            class="link"
            data-test="units-settings-link"
            >{{ t('propUnits.toSettings') }}</router-link
          >
        </Notice>
        <Notice
          v-if="sharesOff"
          level="attention"
          data-test="units-shares-total"
        >
          {{ t('propUnits.sharesTotal', { total: sharesOff }) }}
        </Notice>
        <FilterBar
          :active="showDisabled ? 1 : 0"
          id-base="units-filters"
          @clear="clearDisabled"
        >
          <label class="flex items-center gap-2 text-sm">
            <input
              id="units-show-disabled"
              type="checkbox"
              :checked="showDisabled"
              data-test="units-show-disabled"
              @change="
                setShowDisabled(($event.target as HTMLInputElement).checked)
              "
            />
            {{ t('propUnits.showDisabled') }}
          </label>
        </FilterBar>
      </template>
      <StateBlock
        :state="block"
        :rows="4"
        :error="errorWords(list.error.value)"
        @retry="list.load"
      >
        <template #empty
          ><span data-test="units-none">{{
            t('propUnits.none')
          }}</span></template
        >
        <Card
          v-if="data"
          as="div"
          class="overflow-x-auto"
          data-test="units-frame"
        >
          <table
            id="units-table"
            class="tbl tbl-cards-wide"
            data-test="units-table"
          >
            <thead>
              <tr>
                <th scope="col">{{ t('propUnits.col.unit') }}</th>
                <th scope="col" class="num">{{ t('propUnits.col.share') }}</th>
                <th v-if="showsArea(kind)" scope="col" class="num">
                  {{ t('propUnits.col.area') }}
                </th>
                <th scope="col">{{ t(homeColumnKey(kind)) }}</th>
                <th scope="col">
                  {{ t('propUnits.col.unitOwner', { date: data.date }) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="u in shown"
                :key="u.name"
                :data-disabled="u.disabled ? 'true' : undefined"
                data-test="unit-row"
              >
                <th
                  scope="row"
                  class="th-row"
                  :data-label="t('propUnits.col.unit')"
                >
                  <router-link
                    :to="{ name: 'unit-ledger', params: { unit: u.name } }"
                    class="link"
                    data-test="unit-open"
                    >{{ u.name }}</router-link
                  >
                  <template v-if="u.disabled">{{ ' ' }}</template>
                  <Badge
                    v-if="u.disabled"
                    size="compact"
                    variant="outline"
                    data-test="unit-disabled"
                    >{{ t('propUnits.disabled') }}</Badge
                  >
                </th>
                <td class="num" :data-label="t('propUnits.col.share')">
                  {{ u.share === null ? '—' : `${u.share}%` }}
                </td>
                <td
                  v-if="showsArea(kind)"
                  class="num"
                  :data-label="t('propUnits.col.area')"
                >
                  {{ areaShown(u.area) }}
                </td>
                <td :data-label="t(homeColumnKey(kind))" data-test="unit-home">
                  {{ u.residential ? t('propUnits.yes') : t('propUnits.no') }}
                </td>
                <td
                  :data-label="
                    t('propUnits.col.unitOwner', { date: data.date })
                  "
                  data-test="unit-owner"
                >
                  {{ u.unitOwner ?? '—' }}
                </td>
              </tr>
            </tbody>
          </table>
        </Card>
        <Pager :total="total" :page="page" class="mt-4">
          <template #count>{{ tn('propUnits.count', total) }}</template>
        </Pager>
      </StateBlock>

      <!-- The owner's forms. -->
      <template v-if="data && owner">
        <Card as="section" class="p-4 sm:p-6 space-y-3" data-test="unit-add">
          <h2 class="text-lg font-semibold">{{ t('propUnits.add.title') }}</h2>
          <Alert
            v-if="addDone"
            tone="ok"
            tabindex="-1"
            data-test="unit-add-done"
            >{{ addDone }}</Alert
          >
          <Alert
            v-if="addRefused"
            tone="error"
            tabindex="-1"
            data-test="unit-add-refused"
            >{{ addRefused }}</Alert
          >
          <form
            class="space-y-3"
            novalidate
            data-test="unit-add-submit"
            @submit.prevent="saveAdd"
          >
            <fieldset :disabled="adding" class="space-y-3">
              <div class="space-y-1 max-w-md">
                <Label for="unit-add-name">{{ t('propUnits.add.name') }}</Label>
                <Input
                  id="unit-add-name"
                  v-model="add.name"
                  autocomplete="off"
                  :aria-invalid="!!addErrors.name || undefined"
                  :aria-describedby="described('unit-add', addErrors, 'name')"
                  data-test="unit-add-name"
                />
                <HelpText id="unit-add-name-help">{{
                  t('propUnits.add.nameHelp')
                }}</HelpText>
                <FieldError
                  v-if="addErrors.name"
                  id="unit-add-name-error"
                  field="name"
                  >{{ addErrors.name }}</FieldError
                >
              </div>
              <div class="space-y-1 max-w-xs">
                <Label for="unit-add-share">{{
                  t('propUnits.add.share')
                }}</Label>
                <Input
                  id="unit-add-share"
                  v-model="add.share"
                  inputmode="decimal"
                  autocomplete="off"
                  :aria-invalid="!!addErrors.share || undefined"
                  :aria-describedby="described('unit-add', addErrors, 'share')"
                  data-test="unit-add-share"
                />
                <HelpText id="unit-add-share-help">{{
                  t('propUnits.add.shareHelp')
                }}</HelpText>
                <FieldError
                  v-if="addErrors.share"
                  id="unit-add-share-error"
                  field="share"
                  >{{ addErrors.share }}</FieldError
                >
              </div>
              <div v-if="showsArea(kind)" class="space-y-1 max-w-xs">
                <Label for="unit-add-area">{{ t('propUnits.add.area') }}</Label>
                <Input
                  id="unit-add-area"
                  v-model="add.area"
                  inputmode="decimal"
                  autocomplete="off"
                  :aria-invalid="!!addErrors.area || undefined"
                  :aria-describedby="
                    described('unit-add', addErrors, 'area', false)
                  "
                  data-test="unit-add-area"
                />
                <FieldError
                  v-if="addErrors.area"
                  id="unit-add-area-error"
                  field="area"
                  >{{ addErrors.area }}</FieldError
                >
              </div>
              <label class="flex items-center gap-2 text-sm">
                <input
                  v-model="add.residential"
                  type="checkbox"
                  data-test="unit-add-home"
                />
                {{ homeWords }}
              </label>
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1">
                  <Label for="unit-add-party">{{
                    t('propUnits.add.owner')
                  }}</Label>
                  <Input
                    id="unit-add-party"
                    v-model="add.party"
                    autocomplete="off"
                    :aria-invalid="!!addErrors.party || undefined"
                    :aria-describedby="
                      described('unit-add', addErrors, 'party', false)
                    "
                    data-test="unit-add-party"
                  />
                  <FieldError
                    v-if="addErrors.party"
                    id="unit-add-party-error"
                    field="party"
                    >{{ addErrors.party }}</FieldError
                  >
                </div>
                <div class="space-y-1">
                  <Label for="unit-add-from">{{
                    t('propUnits.add.ownerFrom')
                  }}</Label>
                  <DateField
                    id="unit-add-from"
                    v-model="add.from"
                    optional
                    :error="addErrors.from ?? null"
                    data-test="unit-add-from"
                  />
                </div>
              </div>
              <div class="space-y-1">
                <Label for="unit-add-reason">{{ t('settings.reason') }}</Label>
                <Textarea
                  id="unit-add-reason"
                  v-model="add.reason"
                  rows="2"
                  maxlength="2000"
                  :aria-invalid="!!addErrors.reason || undefined"
                  :aria-describedby="described('unit-add', addErrors, 'reason')"
                  data-test="unit-add-reason"
                />
                <FieldError
                  v-if="addErrors.reason"
                  id="unit-add-reason-error"
                  field="reason"
                  >{{ addErrors.reason }}</FieldError
                >
                <HelpText id="unit-add-reason-help"
                  >{{ t('propUnits.reasonExample') }}
                  {{
                    t('settings.reasonHelp', { name: session.name })
                  }}</HelpText
                >
              </div>
              <Button
                type="submit"
                :disabled="adding"
                data-test="unit-add-save"
                >{{ t('propUnits.add.save') }}</Button
              >
            </fieldset>
          </form>
        </Card>

        <Card
          v-if="units.length"
          as="section"
          class="p-4 sm:p-6 space-y-3"
          data-test="unit-owner-form"
        >
          <h2 class="text-lg font-semibold">
            {{ t('propUnits.owner.title') }}
          </h2>
          <Alert
            v-if="changeDone"
            tone="ok"
            tabindex="-1"
            data-test="unit-owner-done"
            >{{ changeDone }}</Alert
          >
          <Alert
            v-if="changeRefused"
            tone="error"
            tabindex="-1"
            data-test="unit-owner-refused"
            >{{ changeRefused }}</Alert
          >
          <form
            class="space-y-3"
            novalidate
            data-test="unit-owner-submit"
            @submit.prevent="saveChange"
          >
            <fieldset :disabled="changing" class="space-y-3">
              <div class="space-y-1 max-w-md">
                <Label for="unit-owner-unit">{{
                  t('propUnits.owner.unit')
                }}</Label>
                <Select
                  id="unit-owner-unit"
                  v-model="change.unit"
                  :aria-invalid="!!changeErrors.unit || undefined"
                  :aria-describedby="
                    described('unit-owner', changeErrors, 'unit', false)
                  "
                  data-test="unit-owner-unit"
                >
                  <option value="" disabled>
                    {{ t('propUnits.owner.choose') }}
                  </option>
                  <option
                    v-for="u in units.filter((x) => !x.disabled)"
                    :key="u.name"
                    :value="u.name"
                  >
                    {{ u.name }}
                  </option>
                </Select>
                <FieldError
                  v-if="changeErrors.unit"
                  id="unit-owner-unit-error"
                  field="unit"
                  >{{ changeErrors.unit }}</FieldError
                >
              </div>
              <div class="grid gap-3 sm:grid-cols-2">
                <div class="space-y-1">
                  <Label for="unit-owner-party">{{
                    t('propUnits.owner.party')
                  }}</Label>
                  <Input
                    id="unit-owner-party"
                    v-model="change.party"
                    autocomplete="off"
                    :aria-invalid="!!changeErrors.party || undefined"
                    :aria-describedby="
                      described('unit-owner', changeErrors, 'party', false)
                    "
                    data-test="unit-owner-party"
                  />
                  <FieldError
                    v-if="changeErrors.party"
                    id="unit-owner-party-error"
                    field="party"
                    >{{ changeErrors.party }}</FieldError
                  >
                </div>
                <div class="space-y-1">
                  <Label for="unit-owner-from">{{
                    t('propUnits.owner.from')
                  }}</Label>
                  <DateField
                    id="unit-owner-from"
                    v-model="change.from"
                    :error="changeErrors.from ?? null"
                    data-test="unit-owner-from"
                  />
                </div>
              </div>
              <div class="space-y-1">
                <Label for="unit-owner-reason">{{
                  t('settings.reason')
                }}</Label>
                <Textarea
                  id="unit-owner-reason"
                  v-model="change.reason"
                  rows="2"
                  maxlength="2000"
                  :aria-invalid="!!changeErrors.reason || undefined"
                  :aria-describedby="
                    described('unit-owner', changeErrors, 'reason')
                  "
                  data-test="unit-owner-reason"
                />
                <FieldError
                  v-if="changeErrors.reason"
                  id="unit-owner-reason-error"
                  field="reason"
                  >{{ changeErrors.reason }}</FieldError
                >
                <HelpText id="unit-owner-reason-help"
                  >{{ t('propUnits.reasonExample') }}
                  {{
                    t('settings.reasonHelp', { name: session.name })
                  }}</HelpText
                >
              </div>
              <Button
                type="submit"
                :disabled="changing"
                data-test="unit-owner-save"
                >{{ t('propUnits.owner.save') }}</Button
              >
            </fieldset>
          </form>
        </Card>

        <!-- ui r189 (core r140, words-r186f W): withdraw the latest change. -->
        <Card
          v-if="units.length"
          as="section"
          class="p-4 sm:p-6 space-y-3"
          data-test="unit-withdraw-form"
        >
          <h2 class="text-lg font-semibold">
            {{ t('propUnits.withdraw.title') }}
          </h2>
          <HelpText>{{ t('propUnits.withdraw.help') }}</HelpText>
          <Alert
            v-if="withdrawDone"
            tone="ok"
            tabindex="-1"
            data-test="unit-withdraw-done"
            >{{ withdrawDone }}</Alert
          >
          <Alert
            v-if="withdrawRefused"
            tone="error"
            tabindex="-1"
            data-test="unit-withdraw-refused"
            >{{ withdrawRefused }}</Alert
          >
          <form
            class="space-y-3"
            novalidate
            data-test="unit-withdraw-submit"
            @submit.prevent="saveWithdraw"
          >
            <fieldset :disabled="withdrawing" class="min-w-0 space-y-3">
              <div class="space-y-1 max-w-md">
                <Label for="unit-withdraw-unit">{{
                  t('propUnits.owner.unit')
                }}</Label>
                <Select
                  id="unit-withdraw-unit"
                  v-model="withdraw.unit"
                  :aria-invalid="!!withdrawErrors.unit || undefined"
                  :aria-describedby="
                    [
                      withdrawErrors.unit ? 'unit-withdraw-unit-error' : '',
                      previewWords ? 'unit-withdraw-preview' : '',
                    ]
                      .filter(Boolean)
                      .join(' ') || undefined
                  "
                  data-test="unit-withdraw-unit"
                >
                  <option value="" disabled>
                    {{ t('propUnits.owner.choose') }}
                  </option>
                  <option v-for="u in units" :key="u.name" :value="u.name">
                    {{ u.name }}
                  </option>
                </Select>
                <FieldError
                  v-if="withdrawErrors.unit"
                  id="unit-withdraw-unit-error"
                  field="unit"
                  >{{ withdrawErrors.unit }}</FieldError
                >
              </div>
              <p
                v-if="previewWords"
                id="unit-withdraw-preview"
                class="text-sm"
                role="status"
                data-test="unit-withdraw-preview"
              >
                {{ previewWords }}
              </p>
              <div class="space-y-1">
                <Label for="unit-withdraw-reason">{{
                  t('settings.reason')
                }}</Label>
                <Textarea
                  id="unit-withdraw-reason"
                  v-model="withdraw.reason"
                  rows="2"
                  maxlength="2000"
                  :aria-invalid="!!withdrawErrors.reason || undefined"
                  :aria-describedby="
                    described('unit-withdraw', withdrawErrors, 'reason')
                  "
                  data-test="unit-withdraw-reason"
                />
                <FieldError
                  v-if="withdrawErrors.reason"
                  id="unit-withdraw-reason-error"
                  field="reason"
                  >{{ withdrawErrors.reason }}</FieldError
                >
                <HelpText id="unit-withdraw-reason-help">{{
                  t('settings.reasonHelp', { name: session.name })
                }}</HelpText>
              </div>
              <Button
                type="submit"
                variant="destructive"
                :disabled="withdrawing || (!!withdraw.unit && !preview)"
                data-test="unit-withdraw-save"
                >{{ t('propUnits.withdraw.save') }}</Button
              >
            </fieldset>
          </form>
        </Card>
      </template>
    </template>
  </main>
</template>
