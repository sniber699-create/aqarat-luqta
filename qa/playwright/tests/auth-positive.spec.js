const { test, expect } = require('@playwright/test');

const TEST_URL = 'https://aapduimdllxsqgohmnad.supabase.co';
const TEST_KEY = process.env.SUPABASE_TEST_PUBLISHABLE_KEY || '';

const qa = {
  manager: { email: process.env.QA_MANAGER_EMAIL, password: process.env.QA_MANAGER_PASSWORD },
  employee: { email: process.env.QA_EMPLOYEE_EMAIL, password: process.env.QA_EMPLOYEE_PASSWORD },
  admin: { email: process.env.QA_ADMIN_EMAIL, password: process.env.QA_ADMIN_PASSWORD },
};

const qaEmails = Object.values(qa).map((account) => String(account.email || '').trim().toLowerCase());
const credentialsReady = Object.values(qa).every(
  (account) => Boolean(account.email && account.password),
) && new Set(qaEmails).size === qaEmails.length;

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

    // The QA manager and employee must be active members of the same isolated office.
    const employeeMembership = body.members.find(
      (member) => String(member.email || '').toLowerCase() === qa.employee.email.trim().toLowerCase(),
    );
    expect(employeeMembership, 'QA employee must belong to the manager QA office').toBeTruthy();
    expect(employeeMembership.member_role).toBe('employee');
    expect(employeeMembership.status).toBe('active');

    // Office dashboard responses must not expose private WhatsApp/contact fields for listings.
    for (const listing of body.listings) {
      expect(Object.hasOwn(listing, 'whatsapp')).toBe(false);
      expect(Object.hasOwn(listing, 'contact_phone')).toBe(false);
    }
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

  test('manager cannot create sponsored-ad admin uploads', async ({ request }) => {
    const token = await signIn(request, qa.manager);
    const response = await request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, {
      headers: { apikey: TEST_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      data: { action: 'admin_create_upload', ad_id: '00000000-0000-4000-8000-000000000000', file_name: 'qa.png', content_type: 'image/png', file_size: 100 },
    });
    expect(response.status()).toBe(403);
  });

  test('employee cannot create sponsored-ad admin uploads', async ({ request }) => {
    const token = await signIn(request, qa.employee);
    const response = await request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, {
      headers: { apikey: TEST_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      data: { action: 'admin_create_upload', ad_id: '00000000-0000-4000-8000-000000000000', file_name: 'qa.png', content_type: 'image/png', file_size: 100 },
    });
    expect(response.status()).toBe(403);
  });

  test('platform admin passes role check but cannot upload for a missing ad', async ({ request }) => {
    const token = await signIn(request, qa.admin);
    const response = await request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, {
      headers: { apikey: TEST_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      data: { action: 'admin_create_upload', ad_id: '00000000-0000-4000-8000-000000000000', file_name: 'qa.png', content_type: 'image/png', file_size: 100 },
    });
    expect(response.status()).toBe(404);
  });

  test('authenticated employee reaches sponsored-request validation without creating data', async ({ request }) => {
    const token = await signIn(request, qa.employee);
    const response = await request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, {
      headers: { apikey: TEST_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      data: {
        action: 'submit_request',
        request_id: '00000000-0000-4000-8000-000000000000',
        advertiser_name: 'x',
        contact_phone: '123456',
        creative_type: 'image',
        title: 'QA validation probe',
      },
    });
    expect(response.status()).toBe(400);
  });

  test('employee can edit only assigned office listings and cannot directly delete them', async ({ request }) => {
    assertIsolatedTestConfig();
    const managerToken = await signIn(request, qa.manager);
    const employeeToken = await signIn(request, qa.employee);
    const adminToken = await signIn(request, qa.admin);
    const authHeaders = (token) => ({
      apikey: TEST_KEY,
      Authorization: `Bearer ${token}`,
    });
    const managerApi = (token, data) => request.post(`${TEST_URL}/functions/v1/manager-api`, {
      headers: { ...authHeaders(token), 'Content-Type': 'application/json' },
      data,
    });
    const adminApi = (data) => request.post(`${TEST_URL}/functions/v1/admin-api`, {
      headers: { ...authHeaders(adminToken), 'Content-Type': 'application/json' },
      data,
    });

    const employeeResponse = await request.get(`${TEST_URL}/auth/v1/user`, {
      headers: authHeaders(employeeToken),
    });
    expect(employeeResponse.status()).toBe(200);
    const employee = await employeeResponse.json();

    const dashboardResponse = await managerApi(managerToken, { action: 'get_dashboard' });
    expect(dashboardResponse.status()).toBe(200);
    const dashboard = await dashboardResponse.json();
    const otherEmployee = dashboard.members.find(
      (member) => member.member_role === 'employee'
        && member.status === 'active'
        && member.user_id !== employee.id,
    );
    expect(otherEmployee, 'The QA office must contain a second active employee for reassignment checks').toBeTruthy();

    let listingId = null;
    try {
      const insert = await request.post(`${TEST_URL}/rest/v1/listings`, {
        headers: {
          ...authHeaders(employeeToken),
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        data: {
          owner_id: employee.id,
          title: `QA office employee edit ${Date.now()}`,
          governorate: 'دمشق',
          area: 'اختبار',
          property_type: 'شقة',
          deal_type: 'للبيع',
          price: 2,
          currency: 'ل.س',
          area_m2: 90,
          rooms: 2,
          whatsapp: '0000000000',
          description: 'QA-only employee edit and permission flow',
          images: [],
          status: 'pending',
          floor: '1',
          ownership_type: 'طابو أخضر',
          salon_count: 1,
          balcony: 'شرفة',
        },
      });
      expect(insert.status(), 'An active office employee can create a pending office listing').toBe(201);
      const inserted = await insert.json();
      expect(inserted).toHaveLength(1);
      listingId = inserted[0].id;
      expect(inserted[0].office_id).toBe(dashboard.office.id);
      expect(inserted[0].assigned_to).toBe(employee.id);

      const reassignAway = await managerApi(managerToken, {
        action: 'reassign_listing',
        listing_id: listingId,
        target_user_id: otherEmployee.user_id,
      });
      expect(reassignAway.status()).toBe(200);

      const deniedEdit = await managerApi(employeeToken, {
        action: 'update_my_listing',
        listing_id: listingId,
        listing: {
          title: 'QA unauthorized reassignment edit',
          governorate: 'دمشق',
          deal_type: 'للبيع',
          price: 2,
          currency: 'ل.س',
          images: [],
        },
      });
      expect(deniedEdit.status(), 'An employee cannot edit a listing after it is reassigned away').toBe(403);

      const deniedDeleteRequest = await managerApi(employeeToken, {
        action: 'request_delete_listing',
        listing_id: listingId,
      });
      expect(deniedDeleteRequest.status(), 'An employee cannot request deletion of a listing assigned to another employee').toBe(403);

      const reassignBack = await managerApi(managerToken, {
        action: 'reassign_listing',
        listing_id: listingId,
        target_user_id: employee.id,
      });
      expect(reassignBack.status()).toBe(200);

      const employeeEdit = await managerApi(employeeToken, {
        action: 'update_my_listing',
        listing_id: listingId,
        listing: {
          title: 'QA employee updated office listing',
          governorate: 'دمشق',
          area: 'المزة',
          property_type: 'شقة',
          deal_type: 'للبيع',
          price: 3,
          currency: 'ل.س',
          area_m2: 95,
          rooms: 3,
          floor: '2',
          ownership_type: 'طابو أخضر',
          salon_count: 1,
          balcony: 'شرفة',
          whatsapp: '9999999999',
          description: 'Updated by the assigned employee',
          images: [],
        },
      });
      expect(employeeEdit.status(), 'An employee can edit their own assigned office listing').toBe(200);
      const employeeEditBody = await employeeEdit.json();
      expect(employeeEditBody.cleanup_warning).toBe(false);

      const afterEdit = await request.get(
        `${TEST_URL}/rest/v1/listings?id=eq.${listingId}&select=id,title,status,office_id,assigned_to,whatsapp`,
        { headers: authHeaders(employeeToken) },
      );
      expect(afterEdit.status()).toBe(200);
      const updatedRows = await afterEdit.json();
      expect(updatedRows).toHaveLength(1);
      expect(updatedRows[0].title).toBe('QA employee updated office listing');
      expect(updatedRows[0].status).toBe('pending');
      expect(updatedRows[0].office_id).toBe(dashboard.office.id);
      expect(updatedRows[0].assigned_to).toBe(employee.id);
      // The office's private contact must not be replaced by an employee's edit form.
      expect(updatedRows[0].whatsapp).toBeNull();

      const adminEdit = await managerApi(adminToken, {
        action: 'update_my_listing',
        listing_id: listingId,
        listing: {
          title: 'QA platform admin updated office listing',
          governorate: 'دمشق',
          area: 'المزة',
          property_type: 'شقة',
          deal_type: 'للبيع',
          price: 3,
          currency: 'ل.س',
          area_m2: 95,
          rooms: 3,
          whatsapp: '1111111111',
          description: 'Updated by platform admin moderation',
          images: [],
        },
      });
      expect(adminEdit.status(), 'Platform admin can edit a pending office listing from moderation').toBe(200);

      const afterAdminEdit = await request.get(
        `${TEST_URL}/rest/v1/listings?id=eq.${listingId}&select=id,title,status,office_id,assigned_to,whatsapp`,
        { headers: authHeaders(adminToken) },
      );
      expect(afterAdminEdit.status()).toBe(200);
      const adminUpdatedRows = await afterAdminEdit.json();
      expect(adminUpdatedRows).toHaveLength(1);
      expect(adminUpdatedRows[0].title).toBe('QA platform admin updated office listing');
      expect(adminUpdatedRows[0].office_id).toBe(dashboard.office.id);
      expect(adminUpdatedRows[0].assigned_to).toBe(employee.id);
      expect(adminUpdatedRows[0].whatsapp).toBeNull();

      const employeeDelete = await managerApi(employeeToken, {
        action: 'delete_my_listing',
        listing_id: listingId,
      });
      expect(employeeDelete.status(), 'An employee cannot directly delete an office listing').toBe(403);

      const managerEdit = await managerApi(managerToken, {
        action: 'update_listing',
        listing_id: listingId,
        title: 'QA manager updated office listing',
        governorate: 'دمشق',
        deal_type: 'للبيع',
        price: 4,
        currency: 'ل.س',
      });
      expect(managerEdit.status(), 'The office manager can edit any office listing').toBe(200);

      const managerDelete = await managerApi(managerToken, {
        action: 'delete_listing',
        listing_id: listingId,
      });
      expect(managerDelete.status(), 'The office manager can delete the office listing').toBe(200);
      listingId = null;
    } finally {
      if (listingId) {
        const cleanup = await adminApi({ action: 'delete_listing', listing_id: listingId });
        expect([200, 404], 'The QA office listing must be removed after the test').toContain(cleanup.status());
      }
    }
  });

  test('employee draft image is privately uploaded, admin-previewed, published, and cleaned up', async ({ request }) => {
    const managerToken = await signIn(request, qa.manager);
    const employeeToken = await signIn(request, qa.employee);
    const adminToken = await signIn(request, qa.admin);
    const managerDashboardResponse = await invoke(request, 'manager-api', 'get_dashboard', managerToken);
    expect(managerDashboardResponse.status()).toBe(200);
    const managerDashboard = await managerDashboardResponse.json();
    expect(managerDashboard.office?.id, 'QA manager must have an active office').toBeTruthy();
    const authHeaders = (token) => ({
      apikey: TEST_KEY,
      Authorization: `Bearer ${token}`,
    });

    const userResponse = await request.get(`${TEST_URL}/auth/v1/user`, {
      headers: authHeaders(employeeToken),
    });
    expect(userResponse.status()).toBe(200);
    const employee = await userResponse.json();
    const imagePath = `${employee.id}/qa-image-flow-${Date.now()}.png`;
    const imageBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    );

    let listingId = null;
    let uploaded = false;
    try {
      const upload = await request.post(
        `${TEST_URL}/storage/v1/object/property-images-draft/${imagePath}`,
        {
          headers: { ...authHeaders(employeeToken), 'Content-Type': 'image/png', 'x-upsert': 'false' },
          data: imageBytes,
        },
      );
      expect([200, 201]).toContain(upload.status());
      uploaded = true;

      const insert = await request.post(`${TEST_URL}/rest/v1/listings`, {
        headers: {
          ...authHeaders(employeeToken),
          'Content-Type': 'application/json',
          Prefer: 'return=representation',
        },
        data: {
          owner_id: employee.id,
          title: `QA image flow ${Date.now()}`,
          governorate: 'دمشق',
          area: 'اختبار آلي',
          property_type: 'شقة',
          deal_type: 'للبيع',
          price: 1,
          currency: 'ل.س',
          area_m2: 1,
          rooms: 1,
          whatsapp: null,
          description: 'اختبار آلي لمسار صورة المسودة والنشر',
          images: [`draft:${imagePath}`],
          status: 'pending',
          // The database assigns the active employee to their office automatically.
          floor: '1',
          ownership_type: 'طابو أخضر',
          salon_count: 1,
          balcony: 'شرفة',
        },
      });
      expect(insert.status()).toBe(201);
      const rows = await insert.json();
      expect(rows).toHaveLength(1);
      listingId = rows[0].id;

      const signed = await request.post(
        `${TEST_URL}/storage/v1/object/sign/property-images-draft/${imagePath}`,
        {
          headers: { ...authHeaders(adminToken), 'Content-Type': 'application/json' },
          data: { expiresIn: 300 },
        },
      );
      expect(signed.status(), 'platform admin must be able to sign a private draft image for review').toBe(200);
      const signedBody = await signed.json();
      const signedPath = signedBody.signedURL || signedBody.signedUrl;
      expect(signedPath).toBeTruthy();
      // Storage returns a path relative to the Storage API base (/storage/v1), not the project root.
      const signedUrl = /^https?:\/\//i.test(signedPath)
        ? signedPath
        : new URL(signedPath.replace(/^\/+/, ''), TEST_URL + '/storage/v1/').toString();
      const preview = await request.get(signedUrl, {
        headers: { apikey: TEST_KEY },
      });
      const previewBytes = await preview.body();
      expect(preview.status(), `signed draft image preview failed at ${signedUrl}: ${previewBytes.toString()}`).toBe(200);
      expect(Buffer.from(previewBytes).equals(imageBytes)).toBe(true);

      const publish = await request.post(`${TEST_URL}/functions/v1/admin-api`, {
        headers: { ...authHeaders(adminToken), 'Content-Type': 'application/json' },
        data: { action: 'set_listing_status', listing_id: listingId, status: 'published' },
      });
      const publishResponseText = await publish.text();
      expect(publish.status(), `admin publish response: ${publishResponseText}`).toBe(200);
      const publishBody = JSON.parse(publishResponseText);
      expect(publishBody.listing?.status).toBe('published');
      expect(publishBody.cleanup_warning).toBe(false);

      const listingResponse = await request.get(
        `${TEST_URL}/rest/v1/listings?id=eq.${listingId}&select=status,images`,
        { headers: authHeaders(adminToken) },
      );
      expect(listingResponse.status()).toBe(200);
      const publishedRows = await listingResponse.json();
      expect(publishedRows).toHaveLength(1);
      expect(publishedRows[0].status).toBe('published');
      expect(publishedRows[0].images).toHaveLength(1);
      expect(publishedRows[0].images[0]).toContain('/storage/v1/object/public/property-images/');

      const publicImage = await request.get(publishedRows[0].images[0]);
      expect(publicImage.status()).toBe(200);
      expect(Buffer.from(await publicImage.body()).equals(imageBytes)).toBe(true);

      const draftImage = await request.get(
        `${TEST_URL}/storage/v1/object/property-images-draft/${imagePath}`,
        { headers: authHeaders(adminToken) },
      );
      expect([400, 404]).toContain(draftImage.status());
    } finally {
      if (listingId) {
        const cleanup = await request.post(`${TEST_URL}/functions/v1/admin-api`, {
          headers: { ...authHeaders(adminToken), 'Content-Type': 'application/json' },
          data: { action: 'delete_listing', listing_id: listingId },
        });
        expect(cleanup.status(), 'QA image-flow listing must be removed after the test').toBe(200);
      } else if (uploaded) {
        const cleanup = await request.delete(
          `${TEST_URL}/storage/v1/object/property-images-draft`,
          {
            headers: { ...authHeaders(employeeToken), 'Content-Type': 'application/json' },
            data: { prefixes: [imagePath] },
          },
        );
        expect([200, 404]).toContain(cleanup.status());
      }
    }
  });

  test('office manager can upload, publicly read, and delete an office identity image', async ({ request }) => {
    const managerToken = await signIn(request, qa.manager);
    const employeeToken = await signIn(request, qa.employee);
    const dashboard = await invoke(request, 'manager-api', 'get_dashboard', managerToken);
    expect(dashboard.status()).toBe(200);
    const { office } = await dashboard.json();
    expect(office?.id).toMatch(/^[0-9a-f-]{36}$/i);

    const imageBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/mWQAAAAASUVORK5CYII=',
      'base64',
    );
    const managerPath = `${office.id}/${crypto.randomUUID()}.png`;
    const employeePath = `${office.id}/${crypto.randomUUID()}.png`;
    const authHeaders = (token) => ({
      apikey: TEST_KEY,
      Authorization: `Bearer ${token}`,
    });
    let uploaded = false;

    try {
      const employeeUpload = await request.post(
        `${TEST_URL}/storage/v1/object/office-assets/${employeePath}`,
        {
          headers: { ...authHeaders(employeeToken), 'Content-Type': 'image/png', 'x-upsert': 'false' },
          data: imageBytes,
        },
      );
      expect([400, 403], 'employees must not upload office identity assets').toContain(employeeUpload.status());

      const upload = await request.post(
        `${TEST_URL}/storage/v1/object/office-assets/${managerPath}`,
        {
          headers: { ...authHeaders(managerToken), 'Content-Type': 'image/png', 'x-upsert': 'false' },
          data: imageBytes,
        },
      );
      expect(upload.status(), 'active office manager must upload an identity image to their own office folder').toBe(200);
      uploaded = true;

      const publicUrl = `${TEST_URL}/storage/v1/object/public/office-assets/${managerPath}`;
      const publicRead = await request.get(publicUrl);
      const publicBytes = await publicRead.body();
      expect(publicRead.status(), 'office identity image must be publicly readable').toBe(200);
      expect(Buffer.from(publicBytes).equals(imageBytes)).toBe(true);

      const deleteResponse = await request.delete(
        `${TEST_URL}/storage/v1/object/office-assets`,
        {
          headers: { ...authHeaders(managerToken), 'Content-Type': 'application/json' },
          data: { prefixes: [managerPath] },
        },
      );
      expect(deleteResponse.status(), 'active office manager must delete their own identity image').toBe(200);
      uploaded = false;

      const afterDelete = await request.get(`${publicUrl}?qa_cache_bust=${crypto.randomUUID()}`);
      expect([400, 404]).toContain(afterDelete.status());
    } finally {
      if (uploaded) {
        const cleanup = await request.delete(
          `${TEST_URL}/storage/v1/object/office-assets`,
          {
            headers: { ...authHeaders(managerToken), 'Content-Type': 'application/json' },
            data: { prefixes: [managerPath] },
          },
        );
        expect([200, 404]).toContain(cleanup.status());
      }
    }
  });


  test('manager can suspend and reactivate an unassigned QA employee safely', async ({ request }) => {
    const managerToken = await signIn(request, qa.manager);
    const employeeToken = await signIn(request, qa.employee);
    const authHeaders = (token) => ({ apikey: TEST_KEY, Authorization: `Bearer ${token}` });
    const managerApi = (data) => request.post(`${TEST_URL}/functions/v1/manager-api`, {
      headers: { ...authHeaders(managerToken), 'Content-Type': 'application/json' }, data,
    });
    const dashboardResponse = await managerApi({ action: 'get_dashboard' });
    expect(dashboardResponse.status()).toBe(200);
    const dashboard = await dashboardResponse.json();
    const employee = dashboard.members.find(
      (member) => String(member.email || '').toLowerCase() === qa.employee.email.trim().toLowerCase(),
    );
    expect(employee?.member_role).toBe('employee');
    expect(employee?.status).toBe('active');
    expect(dashboard.listings.filter((listing) => listing.assigned_to === employee.user_id)).toHaveLength(0);

    let suspended = false;
    try {
      const suspend = await managerApi({ action: 'set_member_status', member_id: employee.id, status: 'suspended' });
      expect(suspend.status()).toBe(200);
      suspended = true;
      const denied = await request.post(`${TEST_URL}/functions/v1/manager-api`, {
        headers: { ...authHeaders(employeeToken), 'Content-Type': 'application/json' },
        data: { action: 'get_dashboard' },
      });
      expect(denied.status()).toBe(403);
    } finally {
      if (suspended) {
        const reactivate = await managerApi({ action: 'set_member_status', member_id: employee.id, status: 'active' });
        expect(reactivate.status(), 'Restore the pre-existing QA employee membership').toBe(200);
      }
    }

    const restored = await request.post(`${TEST_URL}/functions/v1/manager-api`, {
      headers: { ...authHeaders(employeeToken), 'Content-Type': 'application/json' },
      data: { action: 'get_dashboard' },
    });
    expect(restored.status()).toBe(403);
    const finalDashboard = await managerApi({ action: 'get_dashboard' });
    expect(finalDashboard.status()).toBe(200);
    const finalMember = (await finalDashboard.json()).members.find((member) => member.id === employee.id);
    expect(finalMember?.status).toBe('active');
  });

  test('employee invitation rejects invalid and already-member emails without sending mail', async ({ request }) => {
    const managerToken = await signIn(request, qa.manager);
    const managerApi = (data) => request.post(`${TEST_URL}/functions/v1/manager-api`, {
      headers: { apikey: TEST_KEY, Authorization: `Bearer ${managerToken}`, 'Content-Type': 'application/json' },
      data,
    });
    const invalid = await managerApi({ action: 'invite_employee', email: 'not-an-email' });
    expect(invalid.status()).toBe(400);
    const duplicate = await managerApi({ action: 'invite_employee', email: qa.employee.email });
    expect(duplicate.status()).toBe(409);
    const dashboard = await managerApi({ action: 'get_dashboard' });
    expect(dashboard.status()).toBe(200);
    const employee = (await dashboard.json()).members.find(
      (member) => String(member.email || '').toLowerCase() === qa.employee.email.trim().toLowerCase(),
    );
    expect(employee?.status).toBe('active');
  });


  test('confirmed QA employee can be invited again and accept the office invitation without email delivery', async ({ request }) => {
    const managerToken = await signIn(request, qa.manager);
    const employeeToken = await signIn(request, qa.employee);
    const authHeaders = (token) => ({ apikey: TEST_KEY, Authorization: 'Bearer ' + token });
    const managerApi = (data) => request.post(TEST_URL + '/functions/v1/manager-api', {
      headers: { ...authHeaders(managerToken), 'Content-Type': 'application/json' }, data,
    });
    const employeeApi = (data) => request.post(TEST_URL + '/functions/v1/manager-api', {
      headers: { ...authHeaders(employeeToken), 'Content-Type': 'application/json' }, data,
    });

    const dashboardResponse = await managerApi({ action: 'get_dashboard' });
    expect(dashboardResponse.status()).toBe(200);
    const dashboard = await dashboardResponse.json();
    const employee = dashboard.members.find(
      (member) => String(member.email || '').toLowerCase() === qa.employee.email.trim().toLowerCase(),
    );
    expect(employee?.member_role).toBe('employee');
    expect(employee?.status).toBe('active');
    expect(dashboard.listings.filter((listing) => listing.assigned_to === employee.user_id)).toHaveLength(0);

    let removed = false;
    let accepted = false;
    try {
      const remove = await managerApi({
        action: 'set_member_status', member_id: employee.id, status: 'removed',
      });
      expect(remove.status()).toBe(200);
      removed = true;

      const invite = await managerApi({ action: 'invite_employee', email: qa.employee.email });
      const inviteText = await invite.text();
      expect(invite.status(), 'Re-inviting an existing confirmed QA account must not send email').toBe(200);
      const inviteBody = JSON.parse(inviteText);
      expect(inviteBody.sent_invite).toBe(false);

      const accept = await employeeApi({ action: 'accept_invite' });
      const acceptText = await accept.text();
      expect(accept.status(), 'The invited, email-confirmed QA employee must accept the invitation').toBe(200);
      accepted = true;

      const finalDashboard = await managerApi({ action: 'get_dashboard' });
      expect(finalDashboard.status()).toBe(200);
      const finalMember = (await finalDashboard.json()).members.find((member) => member.id === employee.id);
      expect(finalMember?.status).toBe('active');
    } finally {
      if (removed && !accepted) {
        const current = await managerApi({ action: 'get_dashboard' });
        if (current.status() === 200) {
          const members = (await current.json()).members;
          const state = members.find((member) => member.id === employee.id)?.status;
          if (state === 'removed') {
            const retryInvite = await managerApi({ action: 'invite_employee', email: qa.employee.email });
            if (retryInvite.status() === 200) {
              await employeeApi({ action: 'accept_invite' });
            }
          } else if (state === 'invited') {
            await employeeApi({ action: 'accept_invite' });
          }
        }
      }
    }
  });


  test('sponsored image and video creatives upload, validate, activate, serve signed media and clean up', async ({ request }) => {
    const userToken = await signIn(request, qa.employee);
    const adminToken = await signIn(request, qa.admin);
    const headers = (token, json = true) => ({
      apikey: TEST_KEY,
      Authorization: 'Bearer ' + token,
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    });
    const userApi = (data) => request.post(TEST_URL + '/functions/v1/sponsored-ads-api', {
      headers: headers(userToken), data,
    });
    const adminApi = (data) => request.post(TEST_URL + '/functions/v1/sponsored-ads-api', {
      headers: headers(adminToken), data,
    });
    const mediaCases = [
      {
        type: 'image', mime: 'image/png', name: 'qa-sponsored.png',
        bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=', 'base64'),
      },
      {
        type: 'video', mime: 'video/mp4', name: 'qa-sponsored.mp4',
        // Minimal ISO-BMFF ftyp payload; the API validates stored MIME/size metadata, not video decoding.
        bytes: Buffer.from('00000018667479706d7034320000000069736f6d6d703432', 'hex'),
      },
    ];

    for (const media of mediaCases) {
      const requestId = crypto.randomUUID();
      let adId = null;
      let userPath = null;
      let approvedPath = null;
      let userUploaded = false;
      let adminUploaded = false;
      try {
        const signedRequest = await userApi({
          action: 'create_upload', request_id: requestId,
          file_name: media.name, content_type: media.mime,
          file_size: media.bytes.length, creative_type: media.type,
        });
        const signedRequestText = await signedRequest.text();
        expect(signedRequest.status(), media.type + ' request upload URL: ' + signedRequestText).toBe(200);
        const signedRequestBody = JSON.parse(signedRequestText);
        userPath = signedRequestBody.path;
        expect(userPath).toContain('/' + requestId + '/');

        const userUploadUrl = TEST_URL + '/storage/v1/object/upload/sign/' +
          userPath + '?token=' + encodeURIComponent(signedRequestBody.token);
        const userUpload = await request.put(userUploadUrl, {
          headers: {
            apikey: TEST_KEY, Authorization: 'Bearer ' + userToken,
            'Content-Type': media.mime, 'x-upsert': 'false',
          },
          data: media.bytes,
        });
        const userUploadText = await userUpload.text();
        expect(userUpload.status(), media.type + ' user upload: ' + userUploadText).toBe(200);
        userUploaded = true;

        const submitted = await userApi({
          action: 'submit_request', request_id: requestId,
          advertiser_name: 'QA Media Advertiser', advertiser_email: qa.employee.email,
          contact_phone: '0000000000', category: 'real_estate',
          creative_type: media.type, title: 'QA ' + media.type + ' sponsored lifecycle',
          creative_storage_path: userPath,
          requested_placement: 'home_top', requested_duration_days: 2,
        });
        const submittedText = await submitted.text();
        expect(submitted.status(), media.type + ' request submission: ' + submittedText).toBe(200);
        adId = JSON.parse(submittedText).id;
        expect(adId).toMatch(/^[0-9a-f-]{36}$/i);

        const review = await adminApi({ action: 'update_admin_ad', ad_id: adId, status: 'approved' });
        expect(review.status(), media.type + ' review approval').toBe(200);

        const adminSigned = await adminApi({
          action: 'admin_create_upload', ad_id: adId,
          file_name: media.name, content_type: media.mime, file_size: media.bytes.length,
        });
        const adminSignedText = await adminSigned.text();
        expect(adminSigned.status(), media.type + ' admin upload URL: ' + adminSignedText).toBe(200);
        const adminSignedBody = JSON.parse(adminSignedText);
        approvedPath = adminSignedBody.path;
        expect(approvedPath).toContain('approved/' + adId + '/');

        const adminUploadUrl = TEST_URL + '/storage/v1/object/upload/sign/' +
          approvedPath + '?token=' + encodeURIComponent(adminSignedBody.token);
        const adminUpload = await request.put(adminUploadUrl, {
          headers: {
            apikey: TEST_KEY, Authorization: 'Bearer ' + adminToken,
            'Content-Type': media.mime, 'x-upsert': 'false',
          },
          data: media.bytes,
        });
        const adminUploadText = await adminUpload.text();
        expect(adminUpload.status(), media.type + ' admin upload: ' + adminUploadText).toBe(200);
        adminUploaded = true;

        const activation = await adminApi({
          action: 'update_admin_ad', ad_id: adId, status: 'active',
          payment_status: 'paid', price: 100, currency: 'ل.س',
          duration_days: 2, placement: 'home_top',
          creative_storage_path: approvedPath,
        });
        const activationText = await activation.text();
        expect(activation.status(), media.type + ' activation: ' + activationText).toBe(200);

        const active = await userApi({ action: 'active_ads' });
        expect(active.status()).toBe(200);
        const activeBody = await active.json();
        const servedAd = activeBody.ads.find((ad) => ad.id === adId);
        expect(servedAd, media.type + ' ad should be publicly served').toBeTruthy();
        expect(servedAd.creative_type).toBe(media.type);
        expect(servedAd.media_url).toMatch(/^https?:\/\//);

        const servedMedia = await request.get(servedAd.media_url);
        expect(servedMedia.status(), media.type + ' signed public media retrieval').toBe(200);
        expect(Buffer.from(await servedMedia.body()).equals(media.bytes)).toBe(true);
      } finally {
        if (adId) {
          // Unlink any creative before removing test objects; retain no active test advertisement.
          const unlink = await adminApi({
            action: 'update_admin_ad', ad_id: adId, status: 'rejected',
            payment_status: 'unpaid', creative_url: 'https://example.com/qa-test-creative',
          });
          expect([200, 400, 404], media.type + ' unlink/reject cleanup').toContain(unlink.status());
        }
        if (approvedPath && adminUploaded) {
          const cleanupApproved = await adminApi({
            action: 'admin_cleanup_upload', ad_id: adId, path: approvedPath,
          });
          expect([200, 404], media.type + ' approved media cleanup').toContain(cleanupApproved.status());
        } else if (approvedPath && adId) {
          const cleanupApproved = await adminApi({
            action: 'admin_cleanup_upload', ad_id: adId, path: approvedPath,
          });
          expect([200, 404], media.type + ' unused approved media cleanup').toContain(cleanupApproved.status());
        }
        if (userPath && userUploaded) {
          const cleanupUser = await userApi({ action: 'cleanup_upload', path: userPath });
          expect([200, 404], media.type + ' user upload cleanup').toContain(cleanupUser.status());
        }
        if (adId) console.log('QA_SPONSORED_MEDIA_CLEANUP_ID=' + adId);
      }
    }
  });

  test('sponsored text ad request follows admin approval, paid activation, pause, expiry and rejection', async ({ request }) => {
    const employeeToken = await signIn(request, qa.employee);
    const adminToken = await signIn(request, qa.admin);
    const headers = (token) => ({ apikey: TEST_KEY, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' });
    const userApi = (data) => request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, { headers: headers(employeeToken), data });
    const adminApi = (data) => request.post(`${TEST_URL}/functions/v1/sponsored-ads-api`, { headers: headers(adminToken), data });
    const requestId = crypto.randomUUID();
    let adId = null;
    try {
      const submitted = await userApi({
        action: 'submit_request', request_id: requestId,
        advertiser_name: 'QA Test Advertiser', advertiser_email: qa.employee.email,
        contact_phone: '0000000000', category: 'real_estate', creative_type: 'text',
        title: 'QA sponsored lifecycle',
        content_text: 'Temporary QA text creative for sponsored-ad lifecycle verification.',
        requested_placement: 'home_top', requested_duration_days: 2,
      });
      const submittedText = await submitted.text();
      expect(submitted.status(), `QA sponsored request submission: ${submittedText}`).toBe(200);
      adId = JSON.parse(submittedText).id;
      expect(adId).toMatch(/^[0-9a-f-]{36}$/i);

      const adminList = await adminApi({ action: 'list_admin_ads' });
      expect(adminList.status()).toBe(200);
      expect((await adminList.json()).ads.some((ad) => ad.id === adId && ad.status === 'pending_review')).toBe(true);

      const fields = { ad_id: adId, price: 100, currency: 'ل.س', duration_days: 2, placement: 'home_top' };
      const unpaid = await adminApi({ action: 'update_admin_ad', ...fields, status: 'active', payment_status: 'unpaid' });
      expect(unpaid.status()).toBe(409);
      const approve = await adminApi({ action: 'update_admin_ad', ...fields, status: 'approved', payment_status: 'unpaid' });
      expect(approve.status()).toBe(200);
      const activate = await adminApi({ action: 'update_admin_ad', ...fields, status: 'active', payment_status: 'paid' });
      const activateText = await activate.text();
      expect(activate.status(), `Paid activation response: ${activateText}`).toBe(200);
      const pause = await adminApi({ action: 'update_admin_ad', ...fields, status: 'paused', payment_status: 'paid' });
      expect(pause.status()).toBe(200);
      const expire = await adminApi({ action: 'update_admin_ad', ...fields, status: 'expired', payment_status: 'paid' });
      expect(expire.status()).toBe(200);
      const reject = await adminApi({ action: 'update_admin_ad', ...fields, status: 'rejected', payment_status: 'unpaid' });
      expect(reject.status()).toBe(200);
    } finally {
      if (adId) console.log(`QA_SPONSORED_AD_CLEANUP_ID=${adId}`);
    }
  });

});
