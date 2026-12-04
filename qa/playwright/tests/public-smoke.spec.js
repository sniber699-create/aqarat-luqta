const { test, expect } = require('@playwright/test');

const fs = require('node:fs');
const path = require('node:path');

test('integration UI matches the sponsored upload API contract', () => {
  const integrationPath = path.resolve(__dirname, '../../../index.html');
  const apiPath = path.resolve(__dirname, '../../../supabase/functions/sponsored-ads-api/index.ts');
  const creativeHelperPath = path.resolve(__dirname, '../../../supabase/functions/sponsored-ads-api/sponsored-creative.ts');
  const integration = fs.readFileSync(integrationPath, 'utf8');
  const apiSource = fs.readFileSync(apiPath, 'utf8');
  const creativeHelper = fs.readFileSync(creativeHelperPath, 'utf8');
  expect(integration).toContain('sponsoredApi({action:"create_upload",request_id:requestId,creative_type:type,file_name:file.name,content_type:file.type,file_size:file.size})');
  expect(apiSource).toContain('const creativeType = String(body.creative_type || "");');
  expect(apiSource).toContain('const fileName = String(body.file_name || "").split');
  expect(apiSource).toContain('const contentType = String(body.content_type || "").toLowerCase();');
  expect(apiSource).toContain('const fileSize = Number(body.file_size || 0);');
  expect(apiSource).toContain('inferSponsoredCreativeType(contentType, body.creative_type)');
  expect(creativeHelper).toContain('export function inferSponsoredCreativeType');
  expect(integration).toContain('body.detail-open{overflow:hidden}');
  expect(integration).toContain('update_my_listing');
  expect(integration).toContain('property-images-draft');
  const authHandler = integration.slice(integration.indexOf('sb.auth.onAuthStateChange'), integration.indexOf('await refreshUser'));
  expect(authHandler.split('if(event==="PASSWORD_RECOVERY")').length - 1).toBe(1);
  expect(authHandler.indexOf('if(event==="PASSWORD_RECOVERY")')).toBeLessThan(authHandler.indexOf('await loadProfile()'));
});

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


test.describe('Admin and office manager entry pages', () => {
  test('admin panel shows its login gate on the isolated test project', async ({ page }) => {
    const pageErrors = [];
    const productionRequests = watchForProductionRequests(page);
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/admin/index.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#login')).toBeVisible();
    await expect(page.locator('#loginBtn')).toBeVisible();
    await expect(page.locator('#app')).toBeHidden();

    expect(productionRequests, 'The admin panel must never contact production Supabase').toEqual([]);
    expect(pageErrors, 'Unexpected admin-panel browser errors').toEqual([]);
  });

  test('office manager page shows its login gate on the isolated test project', async ({ page }) => {
    const pageErrors = [];
    const productionRequests = watchForProductionRequests(page);
    page.on('pageerror', error => pageErrors.push(error.message));

    await page.goto('/office-manager.html', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#login')).toBeVisible();
    await expect(page.locator('#loginBtn')).toBeVisible();
    await expect(page.locator('#managerPanels')).toBeHidden();

    expect(productionRequests, 'The manager page must never contact production Supabase').toEqual([]);
    expect(pageErrors, 'Unexpected manager-page browser errors').toEqual([]);
  });
});


test('deployed QA Pages preview serves the public, office, manager, and admin pages', async ({ page }) => {
  const pageErrors = [];
  const productionRequests = watchForProductionRequests(page);
  page.on('pageerror', error => pageErrors.push(error.message));
  const preview = 'https://qa-private-property-images.aqarat-luqta-test-ui.pages.dev';

  await page.goto(preview + '/', { waitUntil: 'domcontentloaded' });
  await expect(page).toHaveTitle(/عقارات لقطة/);
  await expect(page.locator('header')).toContainText('عقارات لقطة');

  await page.goto(preview + '/office.html?slug=office-d62e8bf4', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('body')).toContainText('مكتب الخيالي');

  await page.goto(preview + '/office-manager.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#login')).toBeVisible();

  await page.goto(preview + '/admin/index.html', { waitUntil: 'domcontentloaded' });
  await expect(page.locator('#login')).toBeVisible();
  await expect(page.locator('#loginBtn')).toBeVisible();

  const manifestResponse = await page.request.get(preview + '/admin/manifest.webmanifest');
  expect(manifestResponse.status()).toBe(200);
  const adminManifest = await manifestResponse.json();
  expect(adminManifest.display).toBe('standalone');
  expect(adminManifest.start_url).toBe('/admin/');
  expect(adminManifest.scope).toBe('/admin/');
  const serviceWorkerResponse = await page.request.get(preview + '/admin/admin-sw.js');
  expect(serviceWorkerResponse.status()).toBe(200);
  expect(await serviceWorkerResponse.text()).toContain('Intentionally does not cache');
  await expect.poll(async () => page.evaluate(async () => (
    await navigator.serviceWorker.getRegistrations()
  ).map(registration => new URL(registration.scope).pathname))).toContain('/admin/');
  const adminWorkerScript = await page.evaluate(async () => {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const registration = registrations.find(item => new URL(item.scope).pathname === '/admin/');
    return registration?.active?.scriptURL || registration?.waiting?.scriptURL || registration?.installing?.scriptURL || null;
  });
  expect(adminWorkerScript).toContain('/admin/admin-sw.js');

  expect(productionRequests, 'The deployed QA preview must never contact production Supabase').toEqual([]);
  expect(pageErrors, 'Unexpected errors on deployed QA preview pages').toEqual([]);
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

test.describe('Limited UI release — property details and password recovery', () => {
  test('property details open full-screen without writing visitor analytics', async ({ page }) => {
    const productionRequests = watchForProductionRequests(page);
    // Opening details normally records a visit. Stub only that analytics insert so
    // this UI assertion remains read-only against the shared test database.
    await page.route('**/rest/v1/site_visits**', route => {
      if (route.request().method() === 'POST') {
        return route.fulfill({ status: 201, contentType: 'application/json', body: '[]' });
      }
      return route.continue();
    });
    // Provide a deterministic published listing fixture instead of depending on
    // mutable/shared test-project listing data. This route is GET-only and local
    // to this test; no listing row is created or changed in Supabase.
    await page.route(url => url.hostname === 'aapduimdllxsqgohmnad.supabase.co'
      && url.pathname === '/rest/v1/listings'
      && url.searchParams.get('status') === 'eq.published', route => {
      if (route.request().method() !== 'GET') return route.continue();
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'content-range': '0-0/1' },
        body: JSON.stringify([{
          id: 'qa-property-details',
          title: 'عقار اختبار فتح التفاصيل',
          governorate: 'دمشق',
          area: 'المزة',
          property_type: 'شقة',
          deal_type: 'للبيع',
          price: 100000,
          currency: 'ل.س',
          area_m2: 120,
          rooms: 3,
          whatsapp: null,
          description: 'بيانات اختبار محلية فقط',
          images: [],
          status: 'published',
          created_at: '2026-12-04T00:00:00.000Z',
          office_id: null,
          floor: '2',
          ownership_type: 'طابو أخضر',
          salon_count: 1,
          balcony: 'شرفة'
        }])
      });
    });

    await page.goto('/', { waitUntil: 'domcontentloaded' });
    const firstDetailsButton = page.locator('#cards .card button').filter({ hasText: 'التفاصيل' }).first();
    await expect(firstDetailsButton).toBeVisible({ timeout: 15000 });
    await firstDetailsButton.click();

    const modal = page.locator('#detailModal');
    await expect(modal).toBeVisible();
    await expect(page.locator('body')).toHaveClass(/detail-open/);
    await expect.poll(() => page.locator('body').evaluate(element => getComputedStyle(element).overflow)).toBe('hidden');
    const dimensions = await modal.locator('.modalbox').evaluate(element => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height, viewportWidth: innerWidth, viewportHeight: innerHeight };
    });
    expect(Math.abs(dimensions.width - dimensions.viewportWidth)).toBeLessThanOrEqual(1);
    expect(Math.abs(dimensions.height - dimensions.viewportHeight)).toBeLessThanOrEqual(1);

    await modal.getByRole('button', { name: /إغلاق/ }).click();
    await expect(modal).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/detail-open/);
    expect(productionRequests, 'The browser must never contact production Supabase').toEqual([]);
  });

  test('password recovery event shows the new-password form immediately', async ({ page }) => {
    const productionRequests = watchForProductionRequests(page);
    await page.goto('/', { waitUntil: 'domcontentloaded' });

    // Exercise the UI state handler directly; do not send a reset email or change a password.
    await page.evaluate(() => window.showPasswordRecovery());
    await expect(page.locator('#authModal')).toBeVisible();
    await expect(page.locator('#authForm')).toBeHidden();
    await expect(page.locator('#forgotBtn')).toBeHidden();
    await expect(page.locator('#recoveryVerifyPanel')).toBeHidden();
    await expect(page.locator('#recoveryPanel')).toBeVisible();
    await expect(page.locator('#authTitle')).toHaveText('تعيين كلمة مرور جديدة');

    expect(productionRequests, 'The browser must never contact production Supabase').toEqual([]);
  });
});

