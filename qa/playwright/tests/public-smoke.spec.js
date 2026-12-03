const { test, expect } = require('@playwright/test');

test.describe('Aqarat Luqta — read-only public smoke checks', () => {
  test('home page loads with the platform identity and navigation', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/عقارات لقطة/);
    await expect(page.locator('body')).toContainText('عقارات لقطة');
    await expect(page.locator('header')).toBeVisible();

    expect(pageErrors, 'Unexpected uncaught browser errors').toEqual([]);
  });

  test('public office page renders without a browser crash', async ({ page }) => {
    const pageErrors = [];
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/office.html?slug=office-d62e8bf4', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText(/مكتب|عقارات لقطة/);
    expect(pageErrors, 'Unexpected uncaught browser errors').toEqual([]);
  });
});
