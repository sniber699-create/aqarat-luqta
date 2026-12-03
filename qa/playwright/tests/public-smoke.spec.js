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


// Every privileged API action must reject both a missing and an invalid session
// before it can reach any database or Storage operation.
const protectedActions = {
  'manager-api': [
    'accept_invite',
    'get_dashboard',
    'invite_employee',
    'set_member_status',
    'update_listing',
    'request_delete_listing',
    'review_delete_request',
    'reassign_listing',
    'delete_listing',
    'delete_my_listing',
    'cleanup_my_images',
    'update_office',
  ],
  'admin-api': [
    'get_maintenance',
    'set_maintenance',
    'overview',
    'list_users',
    'resend_confirmation',
    'confirm_user',
    'delete_listing',
    'set_listing_status',
    'list_listings',
    'list_offices',
    'create_office',
    'update_office',
    'set_office_status',
  ],
  'sponsored-ads-api': [
    'list_admin_ads',
    'update_admin_ad',
    'admin_create_upload',
    'admin_cleanup_upload',
    'create_upload',
    'cleanup_upload',
    'submit_request',
  ],
};

for (const [functionName, actions] of Object.entries(protectedActions)) {
  test(`${functionName} rejects missing sessions for every privileged action`, async ({ request }) => {
    for (const action of actions) {
      const response = await request.post(testFunctionUrl(functionName), {
        headers: testApiHeaders(),
        data: { action },
      });
      expect(response.status(), `${functionName} action ${action} must reject unauthenticated calls`).toBe(401);
    }
  });

  test(`${functionName} rejects invalid bearer sessions for every privileged action`, async ({ request }) => {
    for (const action of actions) {
      const response = await request.post(testFunctionUrl(functionName), {
        headers: { ...testApiHeaders(), Authorization: 'Bearer invalid.qa.token' },
        data: { action },
      });
      expect(response.status(), `${functionName} action ${action} must reject invalid sessions`).toBe(401);
    }
  });
}
