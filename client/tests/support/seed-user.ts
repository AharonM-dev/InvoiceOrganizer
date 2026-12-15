import * as fs from 'node:fs';
import * as path from 'node:path';
import { Page, expect } from '@playwright/test';

export interface SeedUser {
  Email: string;
  Password: string;
  Username: string;
}

/**
 * The dev seed user, read from the same place the API reads it (SeedUser in
 * server/API/appsettings.Development.json), so the credentials live in one file only.
 */
export function readSeedUser(): SeedUser {
  const file = path.resolve(__dirname, '../../../server/API/appsettings.Development.json');
  const json = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
  const user = json.SeedUser as SeedUser | undefined;
  if (!user?.Email || !user?.Password) {
    throw new Error(`SeedUser.Email / SeedUser.Password are missing in ${file}`);
  }
  return user;
}

export async function loginAsSeedUser(page: Page): Promise<void> {
  const user = readSeedUser();
  await page.goto('/login');
  await page.getByTestId('login-email').fill(user.Email);
  await page.getByTestId('login-password').fill(user.Password);
  await page.getByTestId('login-submit').click();
  // Login still navigates to /dashboard, which redirects to /home (D-23).
  await expect(page).toHaveURL(/\/home$/);
}
