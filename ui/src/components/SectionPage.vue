<script setup lang="ts">
/**
 * G3 S6 (D3): a section's own page (Reports, Lists) lists the section's
 * pages under short headings (lib/nav SECTION_PARTS), each by its menu name
 * with one line on what it shows. The links are the menu's own, filtered
 * the same way (lib/nav useNav: the company's country and kind, the
 * sign-in), so the page lists exactly what the menu used to list under the
 * section. The page around it gives the title (PageHeader).
 */
import { computed } from 'vue';
import { t } from '../lib/session';
import { SECTION_PARTS, useNav } from '../lib/nav';
import Card from './ui/Card.vue';

const props = defineProps<{
  section: 'nav.reports' | 'nav.lists' | 'nav.accountant';
}>();
const { groups, shown } = useNav();

const parts = computed(() => {
  const links = shown(
    groups.value.find((g) => g.key === props.section)?.children ?? []
  );
  return SECTION_PARTS[props.section]
    .map((p) => ({ ...p, links: links.filter((l) => l.part === p.key) }))
    .filter((p) => p.links.length > 0);
});
const headingId = (key: string) =>
  `section-${props.section.replace('nav.', '')}-${key}`;
</script>

<template>
  <div class="section-page" data-test="section-page" :data-section="section">
    <Card
      v-for="p in parts"
      :key="p.key"
      class="section-part"
      :aria-labelledby="headingId(p.key)"
      :data-part="p.key"
    >
      <h2 :id="headingId(p.key)" class="section-part-title">
        {{ t(p.title) }}
      </h2>
      <ul class="section-part-links">
        <li v-for="l in p.links" :key="l.to">
          <router-link :to="l.to" class="section-link" data-test="section-link"
            ><span class="section-link-name">{{ t(l.key) }}</span
            ><template v-if="l.about"
              >{{ ' '
              }}<span class="section-link-about">{{
                t(l.about)
              }}</span></template
            ></router-link
          >
        </li>
      </ul>
    </Card>
  </div>
</template>

<style>
.section-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 1rem;
  align-items: start;
}
@container content (min-width: 48rem) {
  .section-page {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.section-part-title {
  padding: 0.875rem 1rem 0.375rem;
  font-size: var(--type-section);
  font-weight: 600;
}
.section-part-links {
  list-style: none;
  margin: 0;
  padding: 0 0.5rem 0.5rem;
}
.section-link {
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
  padding: 0.5rem;
  border-radius: var(--radius-md);
  color: var(--color-text);
  text-decoration: none;
}
.section-link:hover {
  background: var(--color-hover);
}
.section-link:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
.section-link-name {
  font-weight: 600;
  overflow-wrap: anywhere;
}
.section-link-about {
  font-size: var(--type-control);
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}
</style>
