import type { AuthLoginResponseDto, AuthUserDto } from '@potenza/shared';
import { apiRequest } from './api-client';

export function loginApi(payload: {
  identifier: string;
  password: string;
}): Promise<AuthLoginResponseDto> {
  return apiRequest<AuthLoginResponseDto>('/auth/login', {
    method: 'POST',
    body: payload,
    skipAuth: true,
    skipRefresh: true,
  });
}

export function refreshApi(): Promise<AuthLoginResponseDto> {
  return apiRequest<AuthLoginResponseDto>('/auth/refresh', {
    method: 'POST',
    skipAuth: true,
    skipRefresh: true,
  });
}

export function logoutApi(): Promise<void> {
  return apiRequest<void>('/auth/logout', {
    method: 'POST',
    skipRefresh: true,
  });
}

export function changePasswordApi(payload: {
  currentPassword: string;
  newPassword: string;
}): Promise<AuthLoginResponseDto> {
  return apiRequest<AuthLoginResponseDto>('/auth/change-password', {
    method: 'POST',
    body: payload,
  });
}

export function getMeApi(): Promise<AuthUserDto> {
  return apiRequest<AuthUserDto>('/auth/me');
}
