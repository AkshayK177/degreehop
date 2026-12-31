import type * as DeviceStorageModule from '../../src/hooks/device-storage.web';

// Expected results come from docs/designs/way-6-enter-record.md, section 3.

jest.mock('expo-sqlite', () => {
  throw new Error('The web file must never import expo-sqlite');
});

type BrowserStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function useBrowserStorage(getStorage: () => BrowserStorage) {
  Object.defineProperty(window, 'localStorage', { configurable: true, get: getStorage });
}

function load() {
  jest.resetModules();
  return jest.requireActual<typeof DeviceStorageModule>('../../src/hooks/device-storage.web').deviceStorage;
}

afterEach(() => {
  Reflect.deleteProperty(window, 'localStorage');
});

test('passes values straight through to the browser', async () => {
  const browser = { getItem: jest.fn(() => ' text '), setItem: jest.fn(), removeItem: jest.fn() };
  useBrowserStorage(() => browser);
  const storage = load();
  await expect(storage.getItem('key')).resolves.toBe(' text ');
  await expect(storage.setItem('key', 'new text')).resolves.toBeUndefined();
  await expect(storage.removeItem('key')).resolves.toBeUndefined();
  expect(browser.getItem.mock.calls).toStrictEqual([['key']]);
  expect(browser.setItem.mock.calls).toStrictEqual([['key', 'new text']]);
  expect(browser.removeItem.mock.calls).toStrictEqual([['key']]);
});

test('nothing saved gives null', async () => {
  useBrowserStorage(() => ({ getItem: () => null, setItem: jest.fn(), removeItem: jest.fn() }));
  await expect(load().getItem('key')).resolves.toBeNull();
});

test('importing the file never touches storage, because pages are built without it', () => {
  const getStorage = jest.fn((): BrowserStorage => {
    throw new Error('blocked');
  });
  useBrowserStorage(getStorage);
  load();
  expect(getStorage).not.toHaveBeenCalled();
});

const fail = () => {
  throw new Error('blocked');
};
// A full browser fails on the call. A browser that blocks storage fails on `window.localStorage`.
test.each<[string, () => BrowserStorage]>([
  ['the call', () => ({ getItem: fail, setItem: fail, removeItem: fail })],
  ['localStorage itself', fail],
])('an error from %s is a rejected promise, not a crash', async (_, getStorage) => {
  useBrowserStorage(getStorage);
  const storage = load();
  // Called first, then checked: an error thrown here would fail the test.
  const calls = [storage.getItem('key'), storage.setItem('key', 'text'), storage.removeItem('key')];
  const results = await Promise.allSettled(calls);
  expect(results.map(({ status }) => status)).toStrictEqual(['rejected', 'rejected', 'rejected']);
});
