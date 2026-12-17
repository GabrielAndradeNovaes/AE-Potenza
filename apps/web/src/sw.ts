import { clientsClaim } from 'workbox-core';
import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching';

interface SwExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}

interface SwFetchEvent extends SwExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response> | Response): void;
}

interface SwMessageEvent extends SwExtendableEvent {
  data?: { type?: string };
}

interface SwClientWindow {
  url: string;
  focused: boolean;
  focus(): Promise<SwClientWindow>;
  navigate?(url: string): Promise<SwClientWindow | null>;
}

interface SwClients {
  matchAll(options?: { type?: string; includeUncontrolled?: boolean }): Promise<SwClientWindow[]>;
  openWindow(url: string): Promise<SwClientWindow | null>;
  claim(): Promise<void>;
}

interface SwPushEvent extends SwExtendableEvent {
  data: {
    json(): unknown;
    text(): string;
  } | null;
}

interface SwNotificationClickEvent extends SwExtendableEvent {
  notification: {
    data?: { url?: string };
    close(): void;
  };
}

interface SwNotificationOptions {
  body?: string;
  icon?: string;
  badge?: string;
  tag?: string;
  renotify?: boolean;
  vibrate?: number[];
  data?: Record<string, unknown>;
  requireInteraction?: boolean;
}

interface SwGlobalScope {
  __WB_MANIFEST: Array<{ url: string; revision: string | null }>;
  registration: {
    showNotification(title: string, options?: SwNotificationOptions): Promise<void>;
  };
  clients: SwClients;
  location: { origin: string };
  skipWaiting(): Promise<void>;
  addEventListener(
    type: 'install' | 'activate',
    listener: (event: SwExtendableEvent) => void,
  ): void;
  addEventListener(type: 'fetch', listener: (event: SwFetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: SwMessageEvent) => void): void;
  addEventListener(type: 'push', listener: (event: SwPushEvent) => void): void;
  addEventListener(
    type: 'notificationclick',
    listener: (event: SwNotificationClickEvent) => void,
  ): void;
}

const sw = self as unknown as SwGlobalScope;

// Atualizacao segura sob demanda: permite o app aplicar nova versao via botao "Atualizar"
// sem interromper um agendamento em preenchimento.
sw.addEventListener('message', (event: SwMessageEvent) => {
  if (event.data?.type === 'SKIP_WAITING') {
    event.waitUntil(sw.skipWaiting());
  }
});

sw.addEventListener('activate', (event: SwExtendableEvent) => {
  event.waitUntil(sw.clients.claim());
});

// SEGURANCA LGPD (Aparelhos Compartilhados): PROIBIDO cachear qualquer resposta de
// /api/** ou /socket.io/** no Cache Storage. Sempre NetworkOnly + no-store.
sw.addEventListener('fetch', (event: SwFetchEvent) => {
  const url = new URL(event.request.url);
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/socket.io/')) {
    event.respondWith(fetch(event.request, { cache: 'no-store' }));
  }
});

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
      const parsed: unknown = event.data.json();
      if (typeof parsed === 'object' && parsed !== null) {
        payload = parsed as IncomingPushPayload;
      } else {
        payload = { body: String(parsed) };
      }
    } catch {
      try {
        payload = { body: event.data.text() };
      } catch {
        payload = {};
      }
    }
  }

  const title = payload.title || 'AE Potenza — Alerta Operacional';
  const body = payload.body || 'Voce recebeu uma nova notificacao.';
  const tag = payload.tag || 'potenza-notification';
  const data = payload.data?.url ? payload.data : { ...(payload.data ?? {}), url: '/approvals' };

  event.waitUntil(
    sw.registration.showNotification(title, {
      body,
      icon: '/pwa-192x192.png',
      badge: '/pwa-192x192.png',
      tag,
      renotify: true,
      vibrate: [200, 100, 200],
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
          if (typeof win.navigate === 'function') {
            await win.navigate(targetUrl).catch(() => undefined);
          }
          await win.focus();
          return;
        }
      }
      await sw.clients.openWindow(targetUrl);
    }),
  );
});
