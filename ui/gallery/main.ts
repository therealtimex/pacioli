/**
 * The Pacioli design gallery (#77): the review bar, or (with `?frame`) one
 * page inside its iframe. The app's own styles, no second copy. Nothing
 * here talks to a server: no fetch, no token, sample data only.
 */
import { createApp } from 'vue';
import { createMemoryHistory, createRouter } from 'vue-router';
import '../src/styles.css';
import { watchScrolling } from '../src/lib/scrollReveal';
import Frame from './Frame.vue';
import Gallery from './Gallery.vue';
import { manifest } from './registry';
import { APP_ROUTES } from './routes';

// Every page and scenario, as data, for the headless pass
// (ui/tests/testGallery.spec.ts) and anyone scripting a review.
(window as unknown as { pacioliGallery: unknown }).pacioliGallery = {
  manifest: manifest(),
};

// As in the app: scrollbars hidden until needed show while they scroll.
watchScrolling();

if (new URLSearchParams(window.location.search).has('frame')) {
  // Components that link (Button with `to`, Card as a router-link) need a
  // router; in memory, so a click never leaves the gallery page.
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      // #69 D1, #77 G2: every app route by its own path and name
      // (ui/src/router.ts), so the Document entries' links and the shell's
      // menus resolve as in the app.
      ...APP_ROUTES.map(([path, name]) => ({
        path,
        name,
        component: { render: () => null },
      })),
      { path: '/:any(.*)*', component: { render: () => null } },
    ],
  });
  // Mounted once the first navigation lands (Product/UX, task inf0 lic
  // re-check S3-1): mounted before it, a page sets up on a route with no
  // name, then useLoad's own-route guard drops every later read (a state's
  // read after its press never ran).
  const app = createApp(Frame).use(router);
  void router.isReady().then(() => app.mount('#app'));
} else {
  createApp(Gallery).mount('#app');
}
