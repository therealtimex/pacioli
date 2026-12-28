import { createApp } from 'vue';
import App from './App.vue';
import { checkBuild, watchBuild } from './lib/build';
import { watchOldFigures } from './lib/oldFigures';
import { router } from './router';
import { applyTheme, storedTheme } from './lib/theme';
import { watchScrolling } from './lib/scrollReveal';
import './styles.css';

// The Human's dark or light choice, before anything shows (theme.ts).
applyTheme(storedTheme());

// A newer UI build on the server: checked on each navigation, when the tab
// comes back into view and every minute (lib/build.ts).
router.afterEach(() => void checkBuild());
watchBuild();
// Whether the figures on the page may be out of date (lib/oldFigures.ts).
watchOldFigures();

// Scrollbars hidden until needed show while they scroll (lib/scrollReveal.ts).
watchScrolling();

createApp(App).use(router).mount('#app');
