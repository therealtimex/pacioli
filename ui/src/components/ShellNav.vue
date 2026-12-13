<script setup lang="ts">
/**
 * #71 (ui r94): what the sidebar (from 1024 px) and the Menu's panel (below
 * it) hold: Pacioli and the company, the navigation (NavBar), and at the
 * foot the account (name and role), which opens the theme, the language and
 * Sign out. The sidebar adds Hide menu, with a sidebar icon (the page gets
 * the full width); the panel has its own Close, in MenuDrawer.
 */
import { computed } from 'vue';
import { session, t } from '../lib/session';
import AccountMenu from './AccountMenu.vue';
import NavBar from './NavBar.vue';
import Icon from './ui/Icon.vue';

defineProps<{ mode: 'side' | 'panel' }>();
const emit = defineEmits<{
  (e: 'hide'): void;
  (e: 'sign-out'): void;
}>();
const role = computed(() =>
  t(
    session.role === 'cashier'
      ? 'app.role.cashier'
      : session.role === 'viewer'
      ? 'app.role.viewer'
      : session.credential && session.credential !== 'owner'
      ? 'app.role.namedApprover'
      : session.owner
      ? 'app.role.owner'
      : 'app.role.approver'
  )
);
</script>

<template>
  <div class="shell-nav" :data-mode="mode">
    <div class="shell-brand flex flex-col">
      <span class="font-bold text-lg">{{ t('app.title') }}</span>
      <span
        v-if="session.company"
        class="text-sm text-text-muted break-words"
        data-test="nav-company"
        >{{ session.company.name }}</span
      >
    </div>
    <NavBar :id-prefix="`nav-${mode}`" />
    <div class="shell-foot">
      <AccountMenu
        up
        :role="role"
        :menu-id="`account-menu-${mode}`"
        @sign-out="emit('sign-out')"
      />
      <button
        v-if="mode === 'side'"
        type="button"
        class="shell-hide"
        data-test="sidebar-hide"
        @click="emit('hide')"
      >
        <Icon name="sidebar-simple" />{{ t('app.hideMenu') }}
      </button>
    </div>
  </div>
</template>

<style>
.shell-nav {
  display: flex;
  flex-direction: column;
  min-height: 100%;
  padding: 0.75rem;
  gap: 0.75rem;
}
.shell-brand {
  display: flex;
  flex-direction: column;
  padding: 0 0.75rem 0.25rem;
}
.shell-foot {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  padding-top: 0.75rem;
  border-top: 1px solid var(--color-border);
}
.shell-hide {
  align-self: flex-start;
  background: none;
  border: 0;
  border-radius: var(--radius-md);
  padding: 0.25rem 0.75rem;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}
/* Its icon (a sidebar) sits before the word (docs/design.md, Icons). */
.shell-hide > .ui-icon {
  margin-right: 0.5rem;
}
.shell-hide:hover {
  color: var(--color-text);
  background: var(--color-chrome-hover);
}
.shell-hide:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--color-focus);
}
</style>
