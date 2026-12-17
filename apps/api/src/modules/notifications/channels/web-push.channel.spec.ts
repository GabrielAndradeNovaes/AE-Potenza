import type { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import webPush from 'web-push';
import type { EnvConfig } from '../../../config/env.schema';
import { WebPushChannel } from './web-push.channel';

function createConfigMock(
  values: Partial<Record<keyof EnvConfig, string>>,
): ConfigService<EnvConfig, true> {
  return {
    get: vi.fn((key: keyof EnvConfig) => values[key] ?? ''),
  } as unknown as ConfigService<EnvConfig, true>;
}

describe('WebPushChannel — Mobile Priority (urgency: high, TTL: 3600) & VAPID Trimming', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('trims VAPID env keys and sends notifications with TTL 3600 and urgency high for Android/iOS wakeup', async () => {
    const setVapidSpy = vi.spyOn(webPush, 'setVapidDetails').mockImplementation(() => undefined);
    const sendSpy = vi
      .spyOn(webPush, 'sendNotification')
      .mockResolvedValue({ statusCode: 201, body: '', headers: {} });

    const channel = new WebPushChannel(
      createConfigMock({
        VAPID_SUBJECT: '  mailto:ti@aepotenza.com.br  ',
        VAPID_PUBLIC_KEY: '  BPublicKeyTrimmed123  ',
        VAPID_PRIVATE_KEY: '  PrivateKeyTrimmed456  ',
      }),
    );

    expect(channel.isEnabled()).toBe(true);
    expect(channel.getPublicKey()).toBe('BPublicKeyTrimmed123');
    expect(setVapidSpy).toHaveBeenCalledWith(
      'mailto:ti@aepotenza.com.br',
      'BPublicKeyTrimmed123',
      'PrivateKeyTrimmed456',
    );

    const result = await channel.sendToSubscription(
      {
        id: 'sub-ios-1',
        endpoint: 'https://web.push.apple.com/Q123456',
        p256dhKey: 'p256dh-sample',
        authSecret: 'auth-sample',
      },
      {
        title: 'Aprovacao < 36h — FIAT NP',
        body: 'O.S. #1001 aguarda aprovacao.',
        tag: 'approval-1001',
        data: { url: '/approvals?orderId=1001' },
      },
    );

    expect(result).toEqual({ success: true, statusCode: 201 });
    expect(sendSpy).toHaveBeenCalledTimes(1);
    expect(sendSpy).toHaveBeenCalledWith(
      {
        endpoint: 'https://web.push.apple.com/Q123456',
        keys: { p256dh: 'p256dh-sample', auth: 'auth-sample' },
      },
      expect.any(String),
      {
        TTL: 3600,
        urgency: 'high',
      },
    );
  });

  it('marks 410 Gone responses as expired for automatic cleanup', async () => {
    vi.spyOn(webPush, 'setVapidDetails').mockImplementation(() => undefined);
    vi.spyOn(webPush, 'sendNotification').mockRejectedValue({
      statusCode: 410,
      message: 'Subscription unsubscribed or expired',
    });

    const channel = new WebPushChannel(
      createConfigMock({
        VAPID_SUBJECT: 'mailto:ti@aepotenza.com.br',
        VAPID_PUBLIC_KEY: 'BPublicKeyTest',
        VAPID_PRIVATE_KEY: 'PrivateKeyTest',
      }),
    );

    const result = await channel.sendToSubscription(
      {
        id: 'sub-expired',
        endpoint: 'https://fcm.googleapis.com/fcm/send/expired-token',
        p256dhKey: 'p256dh',
        authSecret: 'auth',
      },
      {
        title: 'Teste',
        body: 'Corpo',
        tag: 'test',
        data: { url: '/approvals' },
      },
    );

    expect(result.success).toBe(false);
    expect(result.expired).toBe(true);
    expect(result.statusCode).toBe(410);
  });
});
