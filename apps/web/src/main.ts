import { QueryClient, VueQueryPlugin } from '@tanstack/vue-query';
import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './plugins/router';
import { vuetify } from './plugins/vuetify';
import { registerAuthQueryClient } from './stores/auth.store';
import { registerRealtimeQueryClient } from './stores/realtime.store';
import { useThemeStore } from './stores/theme.store';
import '@/styles/main.css';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      staleTime: 30_000,
    },
  },
});

registerAuthQueryClient(queryClient);
registerRealtimeQueryClient(queryClient);

const app = createApp(App);
const pinia = createPinia();
app.use(pinia);
app.use(router);
app.use(vuetify);
app.use(VueQueryPlugin, { queryClient });

useThemeStore(pinia).init();

app.mount('#app');
