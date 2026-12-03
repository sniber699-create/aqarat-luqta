const { test, expect } = require('@playwright/test');

const TEST_URL = 'https://aapduimdllxsqgohmnad.supabase.co';
const TEST_KEY = process.env.SUPABASE_TEST_PUBLISHABLE_KEY || '';

const qa = {
  manager: { email: process.env.QA_MANAGER_EMAIL, password: process.env.QA_MANAGER_PASSWORD },
  employee: { email: process.env.QA_EMPLOYEE_EMAIL, password: process.env.QA_EMPLOYEE_PASSWORD },
  admin: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD },
};

const credentialsReady = Object.values(qa).every(
  (account) => Boolean(account.email && account.password),
);

function assertIsolatedTestConfig() {
  if (process.env.SUPABASE_TEST_URL !== TEST_URL) {
    throw new Error('Refusing authenticated QA tests: SUPABASE_TEST_URL must be the isolated test project.');
  }
  if (!TEST_KEY.startsWith('sb_publishable_')) {
    throw new Error('Refusing authenticated QA tests: a test publishable key is required.');
  }
}

async function signIn(request, account) {
  const response = await request.post(
    `${TEST_URL}/auth/v1/token?grant_type=password`,
    {
      headers: { apikey: TEST_KEY, 'Content-Type': 'application/json' },
      data: { email: account.email, password: account.password },
    },
  );

  expect(response.status(), 'QA identity must sign in successfully').toBe(200);
  const session = await response.json();
  expect(session.access_token, 'Auth must return an access token').toBeTruthy();
  return session.access_token;
}

async function invoke(request, slug, action, token) {
  return request.post(`${TEST_URL}/functions/v1/${slug}`, {
    headers: {
      apikey: TEST_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    data: { action },
  });
}

test.describe('Authenticated QA role boundaries (isolated test project only)', () => {
  test.skip(!credentialsReady, 'Configure isolated QA identity credentials in CI secrets to enable these checks.');

  test.beforeEach(() => {
    assertIsolatedTestConfig();
  });

  test('active office manager can read their office dashboard', async ({ request }) => {
    const token = await signIn(request, qa.manager);
    const response = await invoke(request, 'manager-api', 'get_dashboard', token);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.office?.id).toBeTruthy();
    expect(Array.isArray(body.members)).toBeTruthy();
    expect(Array.isArray(body.listings)).toBeTruthy();
  });

  test('employee cannot access the manager dashboard', async ({ request }) => {
    const token = await signIn(request, qa.employee);
    const response = await invoke(request, 'manager-api', 'get_dashboard', token);
    expect(response.status()).toBe(403);
  });

  test('manager cannot access platform-admin overview', async ({ request }) => {
    const token = await signIn(request, qa.manager);
    const response = await invoke(request, 'admin-api', 'overview', token);
    expect(response.status()).toBe(403);
  });

  test('employee cannot access platform-admin overview', async ({ request }) => {
    const token = await signIn(request, qa.employee);
    const response = await invoke(request, 'admin-api', 'overview', token);
    expect(response.status()).toBe(403);
  });

  test('platform admin can read the platform overview', async ({ request }) => {
    const token = await signIn(request, qa.admin);
    const response = await invoke(request, 'admin-api', 'overview', token);
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(Number.isInteger(body.users)).toBeTruthy();
    expect(Number.isInteger(body.listings)).toBeTruthy();
    expect(Number.isInteger(body.offices)).toBeTruthy();
  });
});
