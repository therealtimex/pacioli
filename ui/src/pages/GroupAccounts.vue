<script setup lang="ts">
/**
 * r28 (agent-dev r55, GET /api/view/group-account-references): the
 * settings and masters that name a group account, each with the fix, and
 * the entries already on accounts that are groups now. A group holds
 * accounts, not entries: a posting that takes one is refused, so each of
 * these must point at one of the group's accounts. Read-only: the page
 * says what to change and where; it changes nothing.
 */
import { computed, onMounted } from 'vue';
import {
  groupFix,
  isSettings,
  referenceSchemaKey,
  type GroupAccountReference,
  type GroupAccountReferencesView,
} from '../lib/groupAccounts';
import { documentTypeName } from '../lib/docTypes';
import { t, tn } from '../lib/session';
import { amt } from '../lib/format';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Card from '../components/ui/Card.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('groupRefs.title'));
const view = useLoad(
  async () =>
    (
      await api.view<{ groupAccountReferences: GroupAccountReferencesView }>(
        token(),
        'group-account-references'
      )
    ).groupAccountReferences
);
onMounted(view.load);

const where = (r: GroupAccountReference) => {
  const k = referenceSchemaKey(r.schemaName);
  return k ? t(k) : r.schemaName;
};
/** A master with a page of its own (by name), else none. */
const pageOf = (r: GroupAccountReference) => {
  switch (r.schemaName) {
    case 'Tax':
      return { name: 'tax-templates', query: { name: r.name } };
    case 'Party':
      return { name: 'contacts', query: { party: r.name } };
    case 'LoyaltyProgram':
      return { name: 'loyalty' };
    case 'FixedAsset':
      return { name: 'assets' };
    case 'AllocationSchedule':
      return { name: 'schedules' };
    default:
      return null;
  }
};
const fixes = computed(() =>
  (view.data.value?.references ?? []).map((r) => ({ r, fix: groupFix(r) }))
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="group-refs">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('groupRefs.title') }}</h1>
      <p class="text-text-muted">{{ t('groupRefs.intro') }}</p>
    </div>
    <Alert v-if="view.error.value" tone="error">{{ view.error.value }}</Alert>
    <Skeleton
      v-if="view.loading.value && !view.data.value"
      :label="t('app.loading')"
      :lines="3"
    />
    <template v-if="view.data.value">
      <Alert
        v-if="!view.data.value.references.length"
        tone="ok"
        data-test="group-refs-none"
        >{{ t('groupRefs.none') }}</Alert
      >
      <Alert v-else tone="warn" data-test="group-refs-some">{{
        tn('groupRefs.some', view.data.value.references.length)
      }}</Alert>

      <Card
        v-if="view.data.value.references.length"
        as="div"
        class="overflow-x-auto"
      >
        <table class="tbl tbl-cards" role="table" data-test="group-refs-table">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('groupRefs.col.where') }}</th>
              <th role="columnheader">{{ t('groupRefs.col.field') }}</th>
              <th role="columnheader">{{ t('groupRefs.col.group') }}</th>
              <th role="columnheader">{{ t('groupRefs.col.fix') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="({ r, fix }, i) in fixes"
              :key="i"
              role="row"
              :data-schema="r.schemaName"
              :data-name="r.name"
              data-test="group-ref"
            >
              <td role="cell" class="break-words">
                <span class="font-medium">{{ where(r) }}</span>
                <template v-if="!isSettings(r)"
                  >{{ ' '
                  }}<router-link
                    v-if="pageOf(r)"
                    :to="pageOf(r)!"
                    class="link break-all"
                    data-test="group-ref-name"
                    >{{ r.name }}</router-link
                  ><span v-else class="break-all" data-test="group-ref-name">{{
                    r.name
                  }}</span></template
                >
              </td>
              <td
                role="cell"
                class="mono text-sm break-all"
                :data-label="t('groupRefs.col.field')"
              >
                {{ r.fieldname }}
              </td>
              <td
                role="cell"
                class="break-words"
                :data-label="t('groupRefs.col.group')"
                data-test="group-ref-account"
              >
                {{ r.account }}
              </td>
              <td
                role="cell"
                class="text-sm break-words"
                :data-label="t('groupRefs.col.fix')"
                data-test="group-ref-fix"
                :data-fix="fix.kind"
              >
                <template v-if="fix.kind === 'tool'"
                  >{{ t('groupRefs.fix.tool') }}{{ ' '
                  }}<code class="mono">{{ fix.tool }}</code></template
                >
                <template v-else-if="fix.kind === 'tax'">{{
                  t('groupRefs.fix.tax')
                }}</template>
                <template v-else-if="fix.kind === 'none'">{{
                  t('groupRefs.fix.none')
                }}</template>
                <span v-else lang="en">{{ fix.text }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </Card>

      <section class="space-y-2" data-test="group-entries">
        <h2 class="text-lg font-semibold">
          {{ t('groupRefs.entriesTitle') }}
        </h2>
        <p
          v-if="!view.data.value.entriesOnGroups"
          class="text-text-muted"
          data-test="group-entries-none"
        >
          {{ t('groupRefs.entriesNone') }}
        </p>
        <template v-else>
          <Alert tone="warn" data-test="group-entries-count">{{
            tn('groupRefs.entriesCount', view.data.value.entriesOnGroups)
          }}</Alert>
          <Card as="div" class="overflow-x-auto">
            <table class="tbl tbl-cards" role="table">
              <thead role="rowgroup">
                <tr role="row">
                  <th role="columnheader">{{ t('groupRefs.col.group') }}</th>
                  <th role="columnheader">
                    {{ t('groupRefs.col.document') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.debit') }}
                  </th>
                  <th class="num" role="columnheader">
                    {{ t('doc.col.credit') }}
                  </th>
                </tr>
              </thead>
              <tbody role="rowgroup">
                <tr
                  v-for="(e, i) in view.data.value.entries"
                  :key="i"
                  role="row"
                  data-test="group-entry"
                >
                  <td role="cell" class="break-words">{{ e.account }}</td>
                  <td role="cell" :data-label="t('groupRefs.col.document')">
                    <router-link
                      :to="{
                        name: 'document',
                        params: {
                          schemaName: e.referenceType,
                          name: e.referenceName,
                        },
                      }"
                      class="link"
                      >{{ documentTypeName(t, e.referenceType) }}{{ ' '
                      }}<span class="id">{{
                        e.referenceName
                      }}</span></router-link
                    >
                  </td>
                  <td role="cell" class="num" :data-label="t('doc.col.debit')">
                    {{ amt(e.debit) }}
                  </td>
                  <td role="cell" class="num" :data-label="t('doc.col.credit')">
                    {{ amt(e.credit) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </Card>
          <p class="text-sm text-text-muted">
            {{ t('groupRefs.entriesHelp') }}
          </p>
        </template>
      </section>
    </template>
  </main>
</template>
