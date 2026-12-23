// Limits the reviewer's shell to commands that only read Git and pull requests.
//
// Exit code 0 lets the command continue. Exit code 2 blocks it and shows the message.

import fs from 'node:fs';

function block(message) {
  console.error(`Blocked: ${message}`);
  process.exit(2);
}

const allowed = [
  /^git (status|diff|log|show)( |$)/,
  /^git branch --show-current$/,
  /^gh pr (view|diff|checks)( |$)/,
];

// Options that can write a file, run another program or open a browser.
// Git accepts shortened options, so these match the beginning of each name.
const unsafeOptions = /(^|\s)(--ou|--ext|--textc|--web)/;

try {
  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const command = (input.tool_input?.command ?? '').trim();

  if (!command) block('the command was empty.');
  if (/[;&|<>`$\\\n\r(){}'"]/.test(command)) block('run one simple command, with no quotes, pipes, redirects or combined commands.');
  if (!allowed.some((pattern) => pattern.test(command))) {
    block('the reviewer can only use git status, diff, log and show, and gh pr view, diff and checks.');
  }
  if (unsafeOptions.test(command)) block('that option can do more than read.');

  process.exit(0);
} catch (error) {
  block(`the command check failed (${error.message}).`);
}
