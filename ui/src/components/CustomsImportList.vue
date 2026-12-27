<script setup lang="ts">
/**
 * Issue 403 (Vietnam): the customs declarations, each once, under the first
 * thing that needs somebody, and what else it waits for in its row.
 */
import { computed } from 'vue';
import {
  groupedImports,
  importStates,
  vatOf,
  type ImportRow,
} from '../lib/customsImports';
import { amt, day } from '../lib/format';
import { t } from '../lib/session';
import Button from './ui/Button.vue';
import Card from './ui/Card.vue';

const props = defineProps<{ imports: ImportRow[] }>();
const groups = computed(() => groupedImports(props.imports));
const others = (d: ImportRow) =>
  importStates(d)
    .slice(1)
    .map((s) => t(`customs.state.${s}`))
    .join(' · ');
</script>

<template>
  <div class="space-y-6" data-test="customs-list">
    <section
      v-for="g in groups"
      :key="g.state"
      class="space-y-2"
      data-test="customs-group"
      :data-state="g.state"
    >
      <h2 class="font-semibold">{{ t(`customs.state.${g.state}`) }}</h2>
      <ul class="space-y-2">
        <li v-for="d in g.rows" :key="d.name">
          <Card
            class="
              flex flex-wrap
              items-start
              justify-between
              gap-x-4 gap-y-3
              p-4
            "
            data-test="customs-row"
          >
            <div class="min-w-0 space-y-1">
              <p class="font-medium tnum">{{ d.declarationNo }}</p>
              <p class="wrap-anywhere text-sm">
                <span class="tnum">{{ day(d.date ?? '') }}</span> ·
                {{ d.party }}
              </p>
              <p class="text-sm tnum" data-test="customs-row-vat">
                {{ t('customs.vat') }}:
                <span class="font-medium"
                  >{{ amt(String(vatOf(d.goods)), 'VND') }} đồng</span
                >
              </p>
              <p
                v-if="others(d)"
                class="text-sm text-text-muted"
                data-test="customs-row-also"
              >
                {{ t('customs.also', { list: others(d) }) }}
              </p>
            </div>
            <Button
              variant="outline"
              size="sm"
              :to="{
                name: 'customs-declaration',
                params: { name: d.declarationNo },
              }"
              :aria-label="`${t('customs.openIt')} ${d.declarationNo}`"
              data-test="customs-open"
              >{{ t('customs.openIt') }}</Button
            >
          </Card>
        </li>
      </ul>
    </section>
  </div>
</template>
