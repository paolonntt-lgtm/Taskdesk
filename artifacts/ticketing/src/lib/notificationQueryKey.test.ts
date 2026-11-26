import { describe, expect, it } from 'vitest';
import { getUserNotificationsQueryKey } from './notificationQueryKey';

describe('notification query key', () => {
  it('keeps each user notification cache separate', () => {
    expect(getUserNotificationsQueryKey(101)).not.toEqual(getUserNotificationsQueryKey(202));
  });
});
