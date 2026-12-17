import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

interface SwClientWindow {
  url: string;
  focused: boolean;
  focus(): Promise<SwClientWindow>;
  navigate?(url: string): Promise<SwClientWindow | null>;
}

interface SwClients {
  matchAll(options?: { type?: string; includeUncontrolled?: boolean }): Promise<SwClientWindow[]>;
  openWindow(url: string): Promise<SwClientWindow | null>;
}

interface SwPushEvent extends Event {
  data: {
    json(): unknown;
    text(): string;
  } | null;
  waitUntil(promise: Promise<unknown>): void;
}

interface SwNotificationClickEvent extends Event {
  notification: {
    data?: { url?: string };
    close(): void;
  };
  waitUntil(promise: Promise<unknown>): void;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  registration: {
    showNotification(
      title: string,
      options?: {
        body?: string;
        tag?: string;
        data?: Record<string, unknown>;
        requireInteraction?: boolean;
      },
    ): Promise<void>;
  };
  clients: SwClients;
  location: { origin: string };
  skipWaiting(): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: SwNotificationClickEvent) => void,
  ): void;
}

const sw = self as unknown as SwGlobalScope;

sw.skipWaiting();
clientsClaim();
cleanupOutdatedCaches();
const precacheManifest = (self as unknown as SwGlobalScope).__WB_MANIFEST;
if (Array.isArray(precacheManifest) && precacheManifest.length > 0) {
  precacheAndRoute(precacheManifest);
}

interface IncomingPushPayload {
  title?: string;
  body?: string;
  tag?: string;
  data?: {
    url?: string;
    orderId?: string;
    approvalId?: string;
    storeId?: string;
  };
}

sw.addEventListener('push', (event: SwPushEvent) => {
  let payload: IncomingPushPayload = {};
  if (event.data) {
    try {
      payload = event.data.json() as IncomingPushPayload;
    } catch {
      payload = { body: event.data.text() };
    }
  }

  const title = payload.title || 'AE Potenza — Alerta Operacional';
  const body = payload.body || 'Voce recebeu uma nova notificacao.';
  const tag = payload.tag || 'potenza-notification';
  const data = payload.data ?? { url: '/approvals' };

  event.waitUntil(
    sw.registration.showNotification(title, {
      body,
      tag,
      data,
      requireInteraction: true,
    }),
  );
});

sw.addEventListener('notificationclick', (event: SwNotificationClickEvent) => {
  event.notification.close();
  const targetPath = event.notification.data?.url || '/approvals';
  const targetUrl = new URL(targetPath, sw.location.origin).toString();

  event.waitUntil(
    sw.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
      for (const win of windows) {
        if (win.url.startsWith(sw.location.origin)) {
          await win.focus();
          if (typeof win.navigate === 'function') {
            await win.navigate(targetUrl);
          }
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    }),
  );
});
