/**
 * Hash routes (#/…), so the server only ever serves `/` and `/assets/…`.
 * Without a token every route but sign-in redirects to sign-in, and no page
 * that shows approvals is rendered.
 */
import { createRouter, createWebHashHistory } from 'vue-router';
import { session } from './lib/session';
import ApprovalList from './pages/ApprovalList.vue';
import Detail from './pages/Detail.vue';
import SignIn from './pages/SignIn.vue';

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/signin', name: 'signin', component: SignIn },
    { path: '/', name: 'list', component: ApprovalList },
    { path: '/a/:id', name: 'detail', component: Detail, props: true },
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
    return { name: 'list' };
  }
  return true;
});
