import { execSync } from 'node:child_process';

const PROTECTED_FILES = [
  'project/src/pages/InboxPage.tsx',
  'project/src/lib/messaging.ts',
];

const allowed = (process.env.ALLOW_EDIT || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const staged = execSync('git diff --cached --name-only', { encoding: 'utf8' })
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

const blocked = staged.filter(
  (file) => PROTECTED_FILES.includes(file) && !allowed.includes(file)
);

if (blocked.length > 0) {
  console.error('Blocked unexpected changes to protected files:');
  for (const file of blocked) {
    console.error(` - ${file}`);
  }
  console.error('Undo those edits or re-run with ALLOW_EDIT="path/to/file".');
  process.exit(1);
}

console.log('Protected file check passed.');
