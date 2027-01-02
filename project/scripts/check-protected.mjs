import { execSync } from 'node:child_process';

const PROTECTED_FILES = [
  'project/src/pages/InboxPage.tsx',
  'project/src/pages/AdminInboxPage.tsx',
  'project/src/lib/messaging.ts',
  'project/src/pages/ArtistDashboard.tsx',
  'project/src/components/TalentCheckoutModal.tsx',
  'project/src/lib/categories.ts',
  'project/src/types/index.ts',
  'project/supabase/migrations/20260908104024_add_talent_categories.sql',
  'project/src/pages/ArtistProfileEditPage.tsx',
  'project/src/pages/LandingPage.tsx',
  'project/src/components/ReviewModal.tsx',
  'project/src/pages/HostDashboard.tsx',
  'project/src/pages/HostProfileView.tsx',
  'project/supabase/migrations/20261230111500_add_host_event_recaps.sql',
  'project/src/components/TalentEarningsTab.tsx',
  'project/src/pages/AdminDashboard.tsx',
  'project/supabase/migrations/20261230201000_add_payout_requests.sql',
  'project/supabase/migrations/20261231110500_add_payout_notifications.sql',
  'project/src/pages/ArtistProfilePage.tsx',
  'project/src/pages/AdminSafetyPage.tsx',
  'project/src/components/Navbar.tsx',
  'project/supabase/migrations/20261231191500_add_safety_alerts.sql',
  'project/supabase/functions/notify-emergency-contact/index.ts',
];

const allowed = (process.env.ALLOW_EDIT || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const baseRef = process.env.GITHUB_BASE_REF;
const diffCommand = baseRef
  ? `git diff --name-only origin/${baseRef}...HEAD`
  : 'git diff --cached --name-only';

const changed = execSync(diffCommand, { encoding: 'utf8' })
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter(Boolean);

const blocked = changed.filter(
  (file) => PROTECTED_FILES.includes(file) && !allowed.includes(file)
);

if (blocked.length > 0) {
  console.error('Blocked unexpected changes to protected files:');
  for (const file of blocked) {
    console.error(` - ${file}`);
  }
  console.error('Undo those edits or opt in with ALLOW_EDIT="path/to/file".');
  process.exit(1);
}

console.log('Protected file check passed.');
