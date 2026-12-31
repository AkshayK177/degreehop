import type { TextStorage } from '@/hooks/record-store';

/**
 * Saves in this browser. Never import expo-sqlite here: its web version needs special server
 * headers. The functions are async so that an error, such as blocked storage, becomes a rejection.
 */
export const deviceStorage: TextStorage = {
  getItem: async (key) => window.localStorage.getItem(key),
  setItem: async (key, value) => window.localStorage.setItem(key, value),
  removeItem: async (key) => window.localStorage.removeItem(key),
};
