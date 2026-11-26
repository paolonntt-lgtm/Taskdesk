import { getListNotificationsQueryKey } from '@workspace/api-client-react';

export function getUserNotificationsQueryKey(userId: number | null | undefined) {
  return [...getListNotificationsQueryKey(), userId ?? 'anonymous'] as const;
}
