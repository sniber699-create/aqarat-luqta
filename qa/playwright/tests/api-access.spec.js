const { test, expect } = require('@playwright/test');

function functionUrl(slug) {
  if (!process.env.SUPABASE_TEST_URL || !process.env.SUPABASE_TEST_PUBLISHABLE_KEY) {
    throw new Error('Isolated Supabase test configuration is required.');
  }
  return new URL(`/functions/v1/${slug}`, process.env.SUPABASE_TEST_URL).toString();
}

const baseHeaders = () => ({
  apikey: process.env.SUPABASE_TEST_PUBLISHABLE_KEY,
  'Content-Type': 'application/json',
});

const protectedActions = {
  'manager-api': [
    'accept_invite', 'get_dashboard', 'invite_employee', 'set_member_status',
    'update_listing', 'request_delete_listing', 'review_delete_request',
    'reassign_listing', 'delete_listing', 'delete_my_listing',
    'cleanup_my_images', 'update_my_listing', 'update_office',
  ],
  'admin-api': [
    'get_maintenance', 'set_maintenance', 'overview', 'list_users',
    'resend_confirmation', 'confirm_user', 'delete_listing',
    'set_listing_status', 'list_listings', 'list_offices',
    'create_office', 'update_office', 'set_office_status',
  ],
  'sponsored-ads-api': [
    'list_admin_ads', 'update_admin_ad', 'admin_create_upload',
    'admin_cleanup_upload', 'create_upload', 'cleanup_upload', 'submit_request',
  ],
};

// Keep each action independent so a slow endpoint is identified precisely,
// rather than causing an entire 12-action batch to time out without a clear cause.
for (const [functionName, actions] of Object.entries(protectedActions)) {
  for (const action of actions) {
    test(`${functionName}.${action} rejects missing sessions`, async ({ request }) => {
      test.setTimeout(50000);
      const response = await request.post(functionUrl(functionName), {
        headers: baseHeaders(),
        data: { action },
        timeout: 45000,
      });
      expect(response.status(), `${functionName}.${action} without Authorization`).toBe(401);
    });

    test(`${functionName}.${action} rejects invalid bearer sessions`, async ({ request }) => {
      test.setTimeout(50000);
      const response = await request.post(functionUrl(functionName), {
        headers: { ...baseHeaders(), Authorization: 'Bearer invalid.qa.token' },
        data: { action },
        timeout: 45000,
      });
      expect(response.status(), `${functionName}.${action} with invalid token`).toBe(401);
    });
  }
}

test('public active sponsored ads remain readable without a session', async ({ request }) => {
      test.setTimeout(50000);
  const response = await request.post(functionUrl('sponsored-ads-api'), {
    headers: baseHeaders(),
    data: { action: 'active_ads' },
    timeout: 45000,
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(Array.isArray(body.ads)).toBe(true);
});

test('anonymous users cannot list private draft image objects', async ({ request }) => {
      test.setTimeout(50000);
  const response = await request.post(
    new URL('/storage/v1/object/list/property-images-draft', process.env.SUPABASE_TEST_URL).toString(),
    {
      headers: baseHeaders(),
      data: { prefix: '', limit: 1, offset: 0, sortBy: { column: 'name', order: 'asc' } },
      timeout: 45000,
    },
  );
  expect(response.status()).toBe(200);
  const objects = await response.json();
  expect(Array.isArray(objects)).toBe(true);
  expect(objects).toHaveLength(0);
});

test('anonymous users cannot upload images to the private draft bucket', async ({ request }) => {
      test.setTimeout(50000);
  const response = await request.post(
    new URL('/storage/v1/object/property-images-draft/anonymous-check.jpg', process.env.SUPABASE_TEST_URL).toString(),
    {
      headers: { apikey: process.env.SUPABASE_TEST_PUBLISHABLE_KEY, 'Content-Type': 'image/jpeg' },
      data: Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
      timeout: 45000,
    },
  );
  expect([400, 401, 403], 'anonymous upload must be denied by the private bucket policy').toContain(response.status());
});
