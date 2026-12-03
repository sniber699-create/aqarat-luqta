const { test, expect } = require('@playwright/test');

function watchForProductionRequests(page) {
  const blocked = [];
  page.on('request', request => {
    try {
      if (new URL(request.url()).hostname === 'lslcprusixcatigmaoza.supabase.co') {
        blocked.push(request.url());
      }
    } catch {}
  });
  return blocked;
}

test.describe('Aqarat Luqta — isolated Supabase test smoke checks', () => {
  test('home page loads with platform identity and sponsored request entry point', async ({ page }) => {
    const pageErrors = [];
    const productionRequests = watchForProductionRequests(page);
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/عقارات لقطة/);
    await expect(page.locator('header')).toContainText('عقارات لقطة');
    await expect(page.locator('#sponsoredRequest')).toBeVisible();
    await expect(page.locator('#sAdSubmit')).toBeVisible();

    expect(productionRequests, 'The browser must never contact production Supabase').toEqual([]);
    expect(pageErrors, 'Unexpected uncaught browser errors').toEqual([]);
  });

  test('public office profile resolves the known test office', async ({ page }) => {
    const pageErrors = [];
    const productionRequests = watchForProductionRequests(page);
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/office.html?slug=office-d62e8bf4', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('body')).toContainText('مكتب الخيالي');

    expect(productionRequests, 'The browser must never contact production Supabase').toEqual([]);
    expect(pageErrors, 'Unexpected uncaught browser errors').toEqual([]);
  });
});
