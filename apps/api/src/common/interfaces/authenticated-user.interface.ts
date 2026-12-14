import type { UserRole } from '@potenza/shared';

export interface AuthenticatedUser {
  id: string;
  fullName: string;
  email: string;
  role: UserRole;
  allStores: boolean;
  mustChangePassword: boolean;
  storeIds: string[];
}

export interface RequestMetadata {
  ipAddress: string | null;
  userAgent: string | null;
  correlationId: string | null;
}
