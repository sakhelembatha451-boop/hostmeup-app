import { test, expect } from '@playwright/test';
import process from 'node:process';

const BASE_URL = process.env.TEST_URL || 'http://127.0.0.1:4173';

for (const path of ['/', '/inbox', '/admin/inbox', '/artist-dashboard']) {
  test(`loads ${path} without crashing`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto(`${BASE_URL}${path}`, { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).not.toBeEmpty();
    expect(errors).toEqual([]);
  });
}
