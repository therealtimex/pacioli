/**
 * Hash routes (#/…), so the server only ever serves `/` and `/assets/…`.
 * Without a token every route but sign-in redirects to sign-in, and no page
 * that shows approvals or the books is rendered.
 */
import { createRouter, createWebHashHistory } from 'vue-router';
import { session } from './lib/session';
import Activity from './pages/Activity.vue';
import ApprovalList from './pages/ApprovalList.vue';
import NewJournalEntry from './pages/NewJournalEntry.vue';
import Bank from './pages/Bank.vue';
import Detail from './pages/Detail.vue';
import DocumentPage from './pages/DocumentPage.vue';
import Home from './pages/Home.vue';
import Ledger from './pages/Ledger.vue';
import SignIn from './pages/SignIn.vue';
import TrialBalance from './pages/TrialBalance.vue';
import Vat from './pages/Vat.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/signin', name: 'signin', component: SignIn },
    { path: '/', name: 'home', component: Home },
    { path: '/approvals', name: 'list', component: ApprovalList },
    // #11: a person drafts a journal entry, and may approve it themselves.
    {
      path: '/new/journal-entry',
      name: 'new-journal-entry',
      component: NewJournalEntry,
    },
    { path: '/a/:id', name: 'detail', component: Detail, props: true },
    // Read-only views (WP5).
    { path: '/tb', name: 'trial-balance', component: TrialBalance },
    { path: '/ledger', name: 'ledger', component: Ledger },
    {
      path: '/doc/:schemaName/:name',
      name: 'document',
      component: DocumentPage,
      props: true,
    },
    { path: '/bank', name: 'bank', component: Bank },
    { path: '/vat', name: 'vat', component: Vat },
    { path: '/activity', name: 'activity', component: Activity },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
});

router.beforeEach((to) => {
  if (!session.token && to.name !== 'signin') {
    return {
      name: 'signin',
      query: to.fullPath !== '/' ? { next: to.fullPath } : {},
    };
  }
  if (session.token && to.name === 'signin') {
    return { name: 'home' };
  }
  return true;
});
