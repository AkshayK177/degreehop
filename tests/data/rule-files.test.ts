/// <reference types="node" />
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkRuleFolder } from './rule-folder';

describe('the real files', () => {
  it('data/rules is well formed', () => {
    expect(checkRuleFolder('data/rules', { mayBeEmpty: false })).toEqual([]);
  });

  it('data/qa-readings is well formed', () => {
    expect(checkRuleFolder('data/qa-readings', { mayBeEmpty: true })).toEqual([]);
  });
});

describe('checkRuleFolder', () => {
  let folder: string;

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'rule-files-'));
  });
  afterEach(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  function save(name: string, content: string) {
    const file = join(folder, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }

  const validRule = {
    schemaVersion: 1,
    id: 'uiuc/example',
    school: 'Example University',
    college: 'Example College',
    major: 'Example',
    status: 'draft',
    approval: { approvedBy: null, approvedOn: null },
    selective: true,
    sources: [{ id: 'page', title: 'Example page', url: 'https://example.edu/page', checkedOn: '2026-12-22' }],
    requirements: [{ id: 'apply', type: 'action', label: 'Apply online', sourceId: 'page', locator: null }],
    windows: null,
    advisorQuestions: ['When does the application open?'],
  };
  const validText = JSON.stringify(validRule);

  // Catches the check passing because it found nothing to check.
  describe.each([
    ['a missing folder', () => rmSync(folder, { recursive: true })],
    ['an empty folder', () => undefined],
    ['only .DS_Store', () => save('.DS_Store', 'not a rule')],
  ])('%s', (_name, prepare) => {
    it('is a problem for data/rules', () => {
      prepare();
      const problems = checkRuleFolder(folder, { mayBeEmpty: false });
      expect(problems).toEqual([`${folder}: (folder): has no rule files`]);
    });

    it('is fine for data/qa-readings', () => {
      prepare();
      expect(checkRuleFolder(folder, { mayBeEmpty: true })).toEqual([]);
    });
  });

  it('accepts a valid file and ignores hidden files beside it', () => {
    save('uiuc/example.json', validText);
    save('uiuc/.DS_Store', 'not a rule');
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([]);
  });

  // Catches stopping at the unreadable file: the broken rule after it must also be reported.
  it('reports invalid JSON and continues with the other files', () => {
    const { status: _status, ...withoutStatus } = validRule;
    save('uiuc/a-broken.json', '{ "id": ');
    save('uiuc/example.json', JSON.stringify(withoutStatus));
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([
      `${folder}/uiuc/a-broken.json: (file): isn't valid JSON`,
      `${folder}/uiuc/example.json: status: is missing`,
    ]);
  });

  it('reports only the invalid JSON when the file beside it is valid', () => {
    save('uiuc/a-broken.json', '');
    save('uiuc/example.json', validText);
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([
      `${folder}/uiuc/a-broken.json: (file): isn't valid JSON`,
    ]);
  });

  // Catches a hidden rule being skipped silently.
  it.each(['uiuc/.economics.json', '.economics.JSON', 'uiuc/.json'])('reports the hidden file %s', (name) => {
    save('uiuc/example.json', validText);
    save(name, validText);
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([`${folder}/${name}: (file): must not start with a dot`]);
  });

  it.each(['.hidden', 'uiuc/.old'])('searches the hidden folder %s', (hidden) => {
    save('uiuc/example.json', validText);
    save(`${hidden}/example.json`, validText);
    save(`${hidden}/.DS_Store`, 'not a rule');
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([
      `${folder}/${hidden}/example.json: id: must match the file's location, "${hidden}/example"`,
    ]);
  });

  // Catches a misnamed rule being skipped silently.
  it.each(['uiuc/other.jsn', 'uiuc/other.JSON', 'uiuc/other'])('reports %s', (name) => {
    save('uiuc/example.json', validText);
    save(name, validText);
    const problems = checkRuleFolder(folder, { mayBeEmpty: true });
    expect(problems).toEqual([`${folder}/${name}: (file): must end in .json`]);
  });

  it('reports a file in the wrong school folder', () => {
    save('utaustin/example.json', validText);
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([
      `${folder}/utaustin/example.json: id: must match the file's location, "utaustin/example"`,
    ]);
  });

  it('reports a file saved outside any school folder', () => {
    save('example.json', validText);
    expect(checkRuleFolder(folder, { mayBeEmpty: false })).toEqual([
      `${folder}/example.json: id: must match the file's location, "example"`,
    ]);
  });
});
