<script setup lang="ts">
/**
 * r28 (agent-dev r55, GET /api/view/group-account-references): the
 * settings and masters that name a group account, each with the fix, and
 * the entries already on accounts that are groups now. A group holds
 * accounts, not entries: a posting that takes one is refused, so each of
 * these must point at one of the group's accounts. Read-only: the page
 * says what to change and where; it changes nothing.
 *
 * Task ga6 (G3 area 7, issue 163): the List template. PageHeader (title,
 * intro, Refresh); the read in StateBlock; each count is an attention
 * notice directly above its own table, the help a note. "Nothing names a
 * group" stays an ok Alert: it's the page's answer. No Pager: this is a
 * to-do list that should be empty.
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
import { errorWords } from '../lib/pageState';
import Alert from '../components/ui/Alert.vue';
import Button from '../components/ui/Button.vue';
import Card from '../components/ui/Card.vue';
import Notice from '../components/ui/Notice.vue';
import PageHeader from '../components/ui/PageHeader.vue';
import StateBlock from '../components/ui/StateBlock.vue';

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
/** StateBlock's state: a failure, still loading, or the answer. */
const block = computed(() => {
  if (view.error.value) return 'error';
  return view.data.value ? 'ready' : 'loading';
});
const fixes = computed(() =>
  (view.data.value?.references ?? []).map((r) => ({ r, fix: groupFix(r) }))
);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="group-refs">
    <PageHeader :title="t('groupRefs.title')" :intro="t('groupRefs.intro')">
      <template #actions>
        <Button
          variant="ghost"
          :aria-busy="view.loading.value ? 'true' : undefined"
          data-test="refresh"
          @click="view.load"
          >{{ t('list.refresh') }}</Button
        >
      </template>
    </PageHeader>
    <StateBlock
      :state="block"
      :rows="3"
      :error="errorWords(view.error.value)"
      retry-focus="block"
      @retry="view.load"
    >
      <div v-if="view.data.value" class="space-y-4">
        <Alert
          v-if="!view.data.value.references.length"
          tone="ok"
          data-test="group-refs-none"
          >{{ t('groupRefs.none') }}</Alert
        >
        <Notice v-else level="attention" data-test="group-refs-some">{{
          tn('groupRefs.some', view.data.value.references.length)
        }}</Notice>

        <Card
          v-if="view.data.value.references.length"
          as="div"
          class="overflow-x-auto"
        >
          <table
            class="tbl tbl-cards"
            role="table"
            data-test="group-refs-table"
          >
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
                    ><span
                      v-else
                      class="break-all"
                      data-test="group-ref-name"
                      >{{ r.name }}</span
                    ></template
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
          <Notice
            v-if="!view.data.value.entriesOnGroups"
            level="note"
            data-test="group-entries-none"
          >
            {{ t('groupRefs.entriesNone') }}
          </Notice>
          <template v-else>
            <Notice level="attention" data-test="group-entries-count">{{
              tn('groupRefs.entriesCount', view.data.value.entriesOnGroups)
            }}</Notice>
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
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('doc.col.debit')"
                    >
                      {{ amt(e.debit) }}
                    </td>
                    <td
                      role="cell"
                      class="num"
                      :data-label="t('doc.col.credit')"
                    >
                      {{ amt(e.credit) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </Card>
            <Notice level="note">{{ t('groupRefs.entriesHelp') }}</Notice>
          </template>
        </section>
      </div>
    </StateBlock>
  </main>
</template>
