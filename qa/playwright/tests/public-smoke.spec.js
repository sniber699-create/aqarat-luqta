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

function testFunctionUrl(slug) {
  if (!process.env.SUPABASE_TEST_URL || !process.env.SUPABASE_TEST_PUBLISHABLE_KEY) {
    throw new Error('Isolated Supabase test configuration is required for API smoke tests.');
  }
  return new URL(`/functions/v1/${slug}`, process.env.SUPABASE_TEST_URL).toString();
}

const testApiHeaders = () => ({
  apikey: process.env.SUPABASE_TEST_PUBLISHABLE_KEY,
  'Content-Type': 'application/json',
});

test.describe('Supabase test Edge Function access controls', () => {
  test('manager dashboard API rejects requests without a user session', async ({ request }) => {
    const response = await request.post(testFunctionUrl('manager-api'), {
      headers: testApiHeaders(),
      data: { action: 'get_dashboard' },
    });
    expect(response.status()).toBe(401);
  });

  test('admin API rejects requests without an admin session', async ({ request }) => {
    const response = await request.post(testFunctionUrl('admin-api'), {
      headers: testApiHeaders(),
      data: { action: 'overview' },
    });
    expect(response.status()).toBe(401);
  });

  test('sponsored request API rejects submissions without a user session', async ({ request }) => {
    const response = await request.post(testFunctionUrl('sponsored-ads-api'), {
      headers: testApiHeaders(),
      data: { action: 'submit_request' },
    });
    expect(response.status()).toBe(401);
  });

  test('public active sponsored ads endpoint responds without mutating data', async ({ request }) => {
    const response = await request.post(testFunctionUrl('sponsored-ads-api'), {
      headers: testApiHeaders(),
      data: { action: 'active_ads' },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Array.isArray(body.ads)).toBe(true);
  });
});

test.describe('Supabase test Edge Function invalid-token checks', () => {
  const invalidSession = { Authorization: 'Bearer invalid.qa.token' };

  test('manager API rejects an invalid bearer token', async ({ request }) => {
    const response = await request.post(testFunctionUrl('manager-api'), {
      headers: { ...testApiHeaders(), ...invalidSession },
      data: { action: 'get_dashboard' },
    });
    expect(response.status()).toBe(401);
  });

  test('admin API rejects an invalid bearer token', async ({ request }) => {
    const response = await request.post(testFunctionUrl('admin-api'), {
      headers: { ...testApiHeaders(), ...invalidSession },
      data: { action: 'overview' },
    });
    expect(response.status()).toBe(401);
  });

  test('sponsored request API rejects an invalid bearer token', async ({ request }) => {
    const response = await request.post(testFunctionUrl('sponsored-ads-api'), {
      headers: { ...testApiHeaders(), ...invalidSession },
      data: { action: 'submit_request' },
    });
    expect(response.status()).toBe(401);
  });
});
