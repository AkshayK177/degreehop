/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename } from 'node:path';

import { checkRule } from '../../src/engine/check-rule';

const startsWithDot = (file: string) => basename(file).startsWith('.');

/** Every file in the folder and its subfolders, including folders that start with a dot. */
function listFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true })
    .flatMap((entry) => {
      const path = `${folder}/${entry.name}`;
      return entry.isDirectory() ? listFiles(path) : [path];
    })
    .sort();
}

function parseJson(text: string): { value: unknown } | null {
  try {
    const value: unknown = JSON.parse(text);
    return { value };
  } catch {
    return null;
  }
}

function checkFile(file: string, folder: string): string[] {
  if (startsWithDot(file)) {
    // System files such as .DS_Store are fine, but a hidden rule must not be missed.
    return file.toLowerCase().endsWith('.json') ? [`${file}: (file): must not start with a dot`] : [];
  }
  if (!file.endsWith('.json')) return [`${file}: (file): must end in .json`];

  const parsed = parseJson(readFileSync(file, 'utf8'));
  if (!parsed) return [`${file}: (file): isn't valid JSON`];

  const expectedId = file.slice(folder.length + 1, -'.json'.length);
  const result = checkRule(parsed.value, expectedId);
  return result.ok ? [] : result.problems.map(({ path, message }) => `${file}: ${path}: ${message}`);
}

/** Checks every rule file in a folder. Returns one line per problem, so `[]` means all are well formed. */
export function checkRuleFolder(folder: string, options: { mayBeEmpty: boolean }): string[] {
  const files = existsSync(folder) ? listFiles(folder) : [];
  const problems = files.flatMap((file) => checkFile(file, folder));
  if (!options.mayBeEmpty && !files.some((file) => file.endsWith('.json'))) {
    problems.push(`${folder}: (folder): has no rule files`);
  }
  return problems;
}
