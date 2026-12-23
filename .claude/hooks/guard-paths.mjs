// Stops an agent from editing files outside the folders it owns.
//
// Claude Code runs this before every edit and sends the details as JSON.
// Exit code 0 lets the edit continue. Exit code 2 blocks it and shows the message.
// The allowed folders are listed after the script name in each agent file.
//
// This covers the Edit and Write tools only. It does not check shell commands.

import fs from 'node:fs';
import path from 'node:path';

function block(message) {
  console.error(`Blocked: ${message}`);
  process.exit(2);
}

// Follow links to the real location, even when the file doesn't exist yet.
function realPath(target) {
  let existing = target;
  const missing = [];
  while (!fs.existsSync(existing)) {
    missing.unshift(path.basename(existing));
    const parent = path.dirname(existing);
    if (parent === existing) break;
    existing = parent;
  }
  return path.join(fs.realpathSync(existing), ...missing);
}

// The project folder, or a separate Git worktree that belongs to it.
function findRoot(file, project) {
  let folder = path.dirname(file);
  while (true) {
    if (folder === project) return project;
    const marker = path.join(folder, '.git');
    if (fs.existsSync(marker) && fs.statSync(marker).isFile()) {
      const link = fs.readFileSync(marker, 'utf8').replace(/^gitdir:\s*/, '').trim();
      const gitFolder = realPath(path.resolve(folder, link));
      if (gitFolder.startsWith(path.join(project, '.git', 'worktrees') + path.sep)) return folder;
    }
    const parent = path.dirname(folder);
    if (parent === folder) return null;
    folder = parent;
  }
}

try {
  const allowed = process.argv.slice(2);
  if (allowed.length === 0) block('no allowed folders were set for this agent.');

  const input = JSON.parse(fs.readFileSync(0, 'utf8'));
  const tool = input.tool_input ?? {};
  const requested = tool.file_path ?? tool.notebook_path;
  if (!requested) block('the edit did not name a file.');
  if (!process.env.CLAUDE_PROJECT_DIR) block('the project folder is unknown.');

  const project = realPath(process.env.CLAUDE_PROJECT_DIR);
  const file = realPath(path.resolve(input.cwd ?? project, requested));
  const root = findRoot(file, project);
  if (!root) block(`${requested} is outside the project.`);

  const relative = path.relative(root, file).split(path.sep).join('/');
  const permitted = allowed.some((item) => relative === item || relative.startsWith(`${item}/`));
  if (!permitted) {
    block(`${relative} belongs to someone else. This agent may edit: ${allowed.join(', ')}. Report the change you need.`);
  }

  // Only Akshay approves a requirement.
  const text = [tool.content, tool.new_string, ...(tool.edits ?? []).map((edit) => edit.new_string)]
    .filter(Boolean)
    .join('\n');
  if (relative.startsWith('data/') && /["']status["']\s*:\s*["']approved["']/i.test(text)) {
    block('only Akshay can mark a requirement as approved. Use "draft" or "under-review".');
  }

  process.exit(0);
} catch (error) {
  block(`the folder check failed (${error.message}).`);
}
