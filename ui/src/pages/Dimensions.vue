<script setup lang="ts">
/**
 * #42 P4 step 2: the cost centres (a tree) and the projects, read-only
 * (GET /api/view/dimensions, agent-dev's r120; the agent creates and edits
 * them through its tools, recorded). A group or disabled centre takes no
 * line; a closed or disabled project neither: each is marked.
 */
import { computed, onMounted } from 'vue';
import { readDimensions, treeRows, type Dimensions } from '../lib/dimensions';
import { t } from '../lib/session';
import { api, token } from '../lib/useApi';
import { useLoad } from '../lib/useLoad';
import { usePageTitle } from '../lib/usePageTitle';
import Alert from '../components/ui/Alert.vue';
import Badge from '../components/ui/Badge.vue';
import Card from '../components/ui/Card.vue';
import EmptyState from '../components/ui/EmptyState.vue';
import Skeleton from '../components/ui/Skeleton.vue';

usePageTitle(() => t('dims.title'));
const dims = useLoad<Dimensions>(async () =>
  readDimensions(await api.view<Record<string, unknown>>(token(), 'dimensions'))
);
onMounted(dims.load);
const rows = computed(() =>
  dims.data.value ? treeRows(dims.data.value.costCenters) : []
);
const projects = computed(() => dims.data.value?.projects ?? []);
</script>

<template>
  <main class="mx-auto max-w-5xl p-3 sm:p-6 space-y-4" data-test="dimensions">
    <div class="space-y-1">
      <h1 class="text-2xl font-semibold">{{ t('dims.title') }}</h1>
      <p class="text-text-muted">{{ t('dims.intro') }}</p>
    </div>
    <Alert v-if="dims.error.value" tone="error">{{ dims.error.value }}</Alert>
    <Skeleton
      v-if="dims.loading.value && !dims.data.value"
      :label="t('app.loading')"
      :lines="4"
    />

    <template v-if="dims.data.value">
      <Card class="p-4 sm:p-6 space-y-3" data-test="dims-cost-centers">
        <h2 class="font-semibold text-lg">{{ t('dims.costCenters') }}</h2>
        <p class="text-sm text-text-muted">{{ t('dims.leavesOnly') }}</p>
        <EmptyState v-if="!rows.length" icon="folder-open">{{
          t('dims.noCostCenters')
        }}</EmptyState>
        <ul v-else role="tree" class="space-y-1" data-test="dims-tree">
          <li
            v-for="r in rows"
            :key="r.node.name"
            role="treeitem"
            :aria-level="r.depth + 1"
            :data-name="r.node.name"
            :data-depth="r.depth"
            data-test="dims-cost-center"
            class="flex flex-wrap items-center gap-2"
            :style="{ paddingLeft: `${r.depth * 1.25}rem` }"
          >
            <span
              class="break-words"
              :class="{
                'font-semibold': r.node.isGroup,
                'text-text-muted line-through': r.node.disabled,
              }"
              >{{ r.node.name }}</span
            >
            <Badge
              v-if="r.node.isGroup"
              variant="outline"
              size="compact"
              data-test="dims-group"
              >{{ t('dims.group') }}</Badge
            >
            <Badge
              v-if="r.node.disabled"
              variant="default"
              size="compact"
              data-test="dims-disabled"
              >{{ t('dims.disabled') }}</Badge
            >
          </li>
        </ul>
      </Card>

      <Card class="p-4 sm:p-6 space-y-3" data-test="dims-projects">
        <h2 class="font-semibold text-lg">{{ t('dims.projects') }}</h2>
        <EmptyState v-if="!projects.length" icon="folder-open">{{
          t('dims.noProjects')
        }}</EmptyState>
        <table
          v-else
          class="tbl tbl-cards"
          role="table"
          data-test="dims-project-table"
        >
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader">{{ t('dims.col.project') }}</th>
              <th role="columnheader">{{ t('dims.col.party') }}</th>
              <th role="columnheader">{{ t('dims.col.status') }}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            <tr
              v-for="p in projects"
              :key="p.name"
              role="row"
              :data-name="p.name"
              data-test="dims-project"
            >
              <td
                role="cell"
                class="break-words"
                :class="{ 'text-text-muted line-through': p.disabled }"
              >
                {{ p.name }}
              </td>
              <td
                role="cell"
                class="break-words"
                :class="{ 'cell-none': !p.party }"
                :data-label="t('dims.col.party')"
              >
                <router-link
                  v-if="p.party"
                  class="link"
                  :to="{ name: 'contacts', query: { party: p.party } }"
                  >{{ p.party }}</router-link
                >
              </td>
              <td role="cell" :data-label="t('dims.col.status')">
                <span data-test="dims-project-status">{{
                  t(p.status === 'closed' ? 'dims.closed' : 'dims.open')
                }}</span
                ><template v-if="p.disabled"
                  >{{ ' '
                  }}<span data-test="dims-disabled"
                    >· {{ t('dims.disabled') }}</span
                  ></template
                >
              </td>
            </tr>
          </tbody>
        </table>
      </Card>
    </template>
  </main>
</template>
