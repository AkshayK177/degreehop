import { JSDOM } from 'jsdom';
import type * as ReactModule from 'react';

import type { CourseDetails } from '../../src/engine/saved-record';
import type * as HookModule from '../../src/hooks/use-student-record';

// Runs the hook with React's own web renderer and our real web storage file, which uses the test
// browser's localStorage. The iPhone's SQLite can't run here.
//
// Jest's own jsdom setting clashes with the Expo preset, because both define `window`. In the
// preset `window` is the global object, so this adds the few browser parts React and the hook use.
const { window: browser } = new JSDOM('', { url: 'https://example.test' });
Object.assign(globalThis, {
  document: browser.document,
  localStorage: browser.localStorage,
  HTMLIFrameElement: browser.HTMLIFrameElement,
  addEventListener: browser.addEventListener.bind(browser),
  removeEventListener: browser.removeEventListener.bind(browser),
});

const KEY = 'degreehop.student-record';
const COURSE: CourseDetails = {
  code: 'CS 225', grade: 'A', whereTaken: 'taken-here', creditHours: 4, term: { season: 'fall', year: 2025 },
};

let mockPlatform = 'web';
jest.mock('react-native', () => ({ Platform: { get OS() { return mockPlatform; } } }));
// The preset builds for iPhone, so without this the hook would get the SQLite file.
jest.mock('@/hooks/device-storage', () => jest.requireActual('../../src/hooks/device-storage.web'));

type Root = { render(node: ReactModule.ReactNode): void; unmount(): void };
type HookResult = ReturnType<typeof HookModule.useStudentRecord>;

/** Fresh modules each time, like opening the app again, because the store is shared. */
function openApp() {
  jest.resetModules();
  const React = jest.requireActual<typeof ReactModule>('react');
  const { createRoot } = jest.requireActual<{ createRoot(container: Element): Root }>('react-dom/client');
  const { renderToString } = jest.requireActual<{ renderToString(node: ReactModule.ReactNode): string }>(
    'react-dom/server',
  );
  const { useStudentRecord } = jest.requireActual<typeof HookModule>('../../src/hooks/use-student-record');

  const seen: HookResult[] = [];
  function Probe() {
    const result = useStudentRecord();
    seen.push(result);
    return React.createElement('p', null, result.state.state);
  }
  const root = createRoot(document.createElement('div'));
  return {
    seen,
    latest: () => seen[seen.length - 1],
    renderOnServer: () => renderToString(React.createElement(Probe)),
    mount: () => React.act(async () => root.render(React.createElement(Probe))),
    unmount: () => React.act(async () => root.unmount()),
    run: (work: () => unknown) => React.act(async () => void (await work())),
  };
}

const savedText = (cumulativeGpa: number) =>
  JSON.stringify({
    version: 1,
    school: 'University of Illinois Urbana-Champaign',
    cumulativeGpa,
    gpaHours: 45,
    courses: [],
  });

/** What a browser sends to this tab when another tab changes storage. */
const otherTabChanged = (key: string | null) =>
  browser.dispatchEvent(new browser.StorageEvent('storage', { key }));

function gpaOf({ state }: HookResult): number | null {
  if (state.state !== 'ready') throw new Error(`Expected ready, got ${state.state}`);
  return state.record.cumulativeGpa;
}

beforeEach(() => {
  mockPlatform = 'web';
  window.localStorage.clear();
});
afterEach(() => jest.restoreAllMocks());

test('a page built on the server says loading and never touches storage', () => {
  window.localStorage.setItem(KEY, savedText(3.5));
  const read = jest.spyOn(browser.Storage.prototype, 'getItem');
  const app = openApp();
  expect(app.renderOnServer()).toBe('<p>loading</p>');
  expect(read).not.toHaveBeenCalled();
});

test('starts as loading, then shows what is saved', async () => {
  window.localStorage.setItem(KEY, savedText(3.5));
  const app = openApp();
  await app.mount();
  expect(app.seen[0].state).toStrictEqual({ state: 'loading' });
  expect(gpaOf(app.latest())).toBe(3.5);
  await app.unmount();
});

test('a change is shown, saved under the key, and found after reopening', async () => {
  const app = openApp();
  await app.mount();
  await app.run(() => app.latest().change({ kind: 'add-course', course: COURSE }));
  expect(app.latest().state).toMatchObject({ state: 'ready', record: { courses: [{ id: 1, ...COURSE }] } });
  expect(JSON.parse(window.localStorage.getItem(KEY) ?? 'null')).toMatchObject({ courses: [{ id: 1, ...COURSE }] });
  await app.unmount();

  const reopened = openApp();
  await reopened.mount();
  expect(reopened.latest().state).toMatchObject({ state: 'ready', record: { courses: [{ id: 1, ...COURSE }] } });
  await reopened.run(() => reopened.latest().deleteAll());
  expect(window.localStorage.getItem(KEY)).toBeNull();
  expect(reopened.latest().state).toMatchObject({ state: 'ready', record: { courses: [] } });
  await reopened.unmount();
});

test('browser storage that is blocked gives unavailable, not an empty record', async () => {
  jest.spyOn(browser.Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('blocked');
  });
  const app = openApp();
  await app.mount();
  expect(app.latest().state).toStrictEqual({ state: 'unavailable' });
  await app.unmount();
});

test('another tab saving or clearing storage updates this one, and other keys are ignored', async () => {
  window.localStorage.setItem(KEY, savedText(3.5));
  const app = openApp();
  await app.mount();

  window.localStorage.setItem(KEY, savedText(3.6));
  await app.run(() => otherTabChanged('something-else'));
  expect(gpaOf(app.latest())).toBe(3.5);
  await app.run(() => otherTabChanged(KEY));
  expect(gpaOf(app.latest())).toBe(3.6);

  window.localStorage.clear();
  await app.run(() => otherTabChanged(null));
  expect(gpaOf(app.latest())).toBeNull();
  await app.unmount();
});

test('stops listening after unmounting', async () => {
  const added = jest.spyOn(window, 'addEventListener');
  const removed = jest.spyOn(window, 'removeEventListener');
  const app = openApp();
  await app.mount();
  const listeners = added.mock.calls.filter(([type]) => type === 'storage').map(([, listener]) => listener);
  expect(listeners).toHaveLength(1);
  expect(removed.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);

  await app.unmount();
  expect(removed).toHaveBeenCalledWith('storage', listeners[0]);
  const read = jest.spyOn(browser.Storage.prototype, 'getItem');
  otherTabChanged(KEY);
  await new Promise((resolve) => setTimeout(resolve, 5));
  expect(read).not.toHaveBeenCalled();
});

test('on iPhone it loads but adds no browser listener', async () => {
  mockPlatform = 'ios';
  window.localStorage.setItem(KEY, savedText(3.5));
  const added = jest.spyOn(window, 'addEventListener');
  const app = openApp();
  await app.mount();
  expect(gpaOf(app.latest())).toBe(3.5);
  expect(added.mock.calls.filter(([type]) => type === 'storage')).toHaveLength(0);
  await app.unmount();
});
