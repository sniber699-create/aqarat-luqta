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
    'cleanup_my_images', 'update_office',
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

for (const [functionName, actions] of Object.entries(protectedActions)) {
  test(`${functionName}: all ${actions.length} protected actions reject missing sessions`, async ({ request }) => {
    for (const action of actions) {
      const response = await request.post(functionUrl(functionName), {
        headers: baseHeaders(),
        data: { action },
      });
      expect(response.status(), `${functionName}.${action} without Authorization`).toBe(401);
    }
  });

  test(`${functionName}: all ${actions.length} protected actions reject invalid bearer sessions`, async ({ request }) => {
    for (const action of actions) {
      const response = await request.post(functionUrl(functionName), {
        headers: { ...baseHeaders(), Authorization: 'Bearer invalid.qa.token' },
        data: { action },
      });
      expect(response.status(), `${functionName}.${action} with invalid token`).toBe(401);
    }
  });
}

test('public active sponsored ads remain readable without a session', async ({ request }) => {
  const response = await request.post(functionUrl('sponsored-ads-api'), {
    headers: baseHeaders(),
    data: { action: 'active_ads' },
  });
  expect(response.status()).toBe(200);
  const body = await response.json();
  expect(Array.isArray(body.ads)).toBe(true);
});
