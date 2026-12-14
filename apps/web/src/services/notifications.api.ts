import type {
  PushSubscriptionPayload,
  TestPushResponseDto,
  UnsubscribePushPayload,
  VapidPublicKeyResponseDto,
} from '@potenza/shared';
import { apiRequest } from './api-client';

export function getVapidPublicKeyApi(): Promise<VapidPublicKeyResponseDto> {
  return apiRequest<VapidPublicKeyResponseDto>('/notifications/vapid-public-key');
}

export function registerPushSubscriptionApi(
  payload: PushSubscriptionPayload,
): Promise<{ id: string; registered: boolean }> {
  return apiRequest<{ id: string; registered: boolean }>('/notifications/subscriptions', {
    method: 'POST',
    body: payload,
  });
}

export function removePushSubscriptionApi(
  payload?: UnsubscribePushPayload,
): Promise<{ removed: number }> {
  return apiRequest<{ removed: number }>('/notifications/subscriptions', {
    method: 'DELETE',
    body: payload ?? {},
  });
}

export function sendTestPushApi(): Promise<TestPushResponseDto> {
  return apiRequest<TestPushResponseDto>('/notifications/test', {
    method: 'POST',
  });
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
