import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { deviceStorage } from '@/hooks/device-storage';
import {
  createRecordStore,
  RECORD_KEY,
  type RecordState,
  type RecordStore,
} from '@/hooks/record-store';

/** Shared, so every screen sees the same record and saves run in one queue. */
const store = createRecordStore(deviceStorage);

/** One object, because React expects the same snapshot each time it asks. */
const SERVER_STATE: RecordState = { state: 'loading' };
const getServerState = () => SERVER_STATE;

/** The student's saved record on this device, and the ways to change it. */
export function useStudentRecord(): { state: RecordState } & Pick<
  RecordStore,
  'load' | 'change' | 'deleteAll'
> {
  const state = useSyncExternalStore(store.subscribe, store.getState, getServerState);

  // In an effect because web pages are built in Node.js, which has no localStorage.
  useEffect(() => {
    void store.load();
    if (Platform.OS !== 'web') return;

    // Browsers send this event only to the other tabs, never the one that saved.
    const onStorage = (event: StorageEvent) => {
      // The key is null when the browser's storage is cleared all at once.
      if (event.key === RECORD_KEY || event.key === null) void store.load();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  return { state, load: store.load, change: store.change, deleteAll: store.deleteAll };
}
