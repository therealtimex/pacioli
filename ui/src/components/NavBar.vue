<script setup lang="ts">
/**
 * #71 (ui r94): the navigation as a vertical list, in the sidebar from
 * 1024 px and in the Menu's panel below it: Home and Approvals, then the
 * sections in their groups (Trading, Books, Manage; lib/nav NAV_GROUPS). A
 * section with pages links to its first page; while one of its pages is
 * open, its pages show under it (`subnav`). A cashier sees the till only.
 * G3 S6: each item has its icon (D1, Phosphor); Reports and Lists open a
 * page of their own that lists their pages (D3), so nothing shows under
 * them and they are the current item on each of their pages.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import { useNav } from '../lib/nav';
import { waiting, waitingShown } from '../lib/waiting';
import Badge from './ui/Badge.vue';
import Icon from './ui/Icon.vue';

/** S4 9: the sidebar's and the panel's lists each have their own ids. */
const props = withDefaults(defineProps<{ idPrefix?: string }>(), {
  idPrefix: 'nav',
});
const { openGroup, shown, within, active, current, top, sectionGroups } =
  useNav();
const groupId = (key: string) =>
  `${props.idPrefix}-${key.replace(/[^A-Za-z0-9-]/g, '-')}`;
/**
 * #71 (task 71): beside Approvals, how many requests wait (lib/waiting):
 * the number shown, its words read out. Never for a cashier.
 */
const count = computed(() =>
  session.role === 'cashier' ? null : waitingShown(waiting.count)
);
</script>

<template>
  <nav class="side-nav" :aria-label="t('app.sections')" data-test="nav">
    <ul class="side-list">
      <li v-for="g in top" :key="g.key">
        <router-link
          :to="g.to"
          class="nav-link"
          :class="{ 'nav-link-active': active(g) }"
          :aria-current="active(g) ? 'page' : undefined"
          :data-nav="g.key"
          ><Icon v-if="g.icon" :name="g.icon" class="nav-icon" /><span
            class="nav-label"
            >{{ t(g.key) }}</span
          ><template v-if="g.key === 'nav.approvals' && count !== null"
            ><Badge
              variant="info"
              size="compact"
              class="nav-count"
              aria-hidden="true"
              data-test="nav-waiting"
              >{{ count }}</Badge
            ><span class="sr-only" data-test="nav-waiting-words"
              >{{ ' ' }}{{ t('nav.waiting', { count }) }}</span
            ></template
          ></router-link
        >
      </li>
    </ul>
    <div v-for="ng in sectionGroups" :key="ng.key" class="side-group">
      <p
        :id="groupId(ng.key)"
        class="side-group-title"
        :data-nav-group="ng.key"
      >
        {{ t(ng.key) }}
      </p>
      <ul class="side-list" :aria-labelledby="groupId(ng.key)">
        <li v-for="g in ng.sections" :key="g.key">
          <router-link
            :to="g.to"
            class="nav-link"
            :class="{
              'nav-link-active': current(g),
              'nav-link-open': active(g) && !current(g),
            }"
            :aria-current="current(g)"
            :data-nav="g.key"
            ><Icon v-if="g.icon" :name="g.icon" class="nav-icon" /><span
              class="nav-label"
              >{{ t(g.key) }}</span
            ></router-link
          >
          <ul
            v-if="g.children && !g.page && openGroup === g"
            class="side-list side-sub"
            :aria-label="t(g.key)"
            role="group"
            data-test="subnav"
          >
            <li v-for="l in shown(g.children)" :key="l.to">
              <router-link
                :to="l.to"
                class="nav-link"
                :class="{ 'nav-link-active': within(l) }"
                :aria-current="within(l) ? 'page' : undefined"
                >{{ t(l.key) }}</router-link
              >
            </li>
          </ul>
        </li>
      </ul>
    </div>
  </nav>
</template>

<style>
.side-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.125rem;
}
.side-group {
  margin-top: 1rem;
}
.side-group-title {
  margin: 0 0 0.25rem;
  padding: 0 0.75rem;
  font-size: 0.75rem;
  font-weight: 600;
  letter-spacing: 0.04em;
  text-transform: uppercase;
  color: var(--color-text-muted);
}
.side-sub {
  margin: 0.125rem 0 0.25rem 1.25rem;
  padding-left: 0.5rem;
  border-left: 1px solid var(--color-border);
}
.nav-link {
  display: block;
  border-radius: var(--radius-md);
  padding: 0.375rem 0.75rem;
  font-size: 0.875rem;
  color: var(--color-text-muted);
  text-decoration: none;
}
/* A section: its icon, then its name (and Approvals' count at the end). */
.nav-link[data-nav] {
  display: flex;
  align-items: center;
  gap: 0.5rem;
}
.nav-link .nav-icon {
  width: 1.125rem;
  height: 1.125rem;
}
.nav-label {
  min-width: 0;
  overflow-wrap: anywhere;
}
.nav-count {
  margin-left: auto;
  flex-shrink: 0;
}
.nav-link:hover {
  background: var(--color-chrome-hover);
  color: var(--color-text);
}
.nav-link-active {
  background: var(--color-chrome-selected);
  color: var(--color-text);
  font-weight: 600;
}
/* S4 12: the open section is bold, without the fill: only the current page
   looks selected. */
.nav-link-open {
  color: var(--color-text);
  font-weight: 600;
}
.nav-link:focus-visible {
  outline: none;
  box-shadow: inset 0 0 0 2px var(--color-focus);
}
</style>
