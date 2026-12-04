const { test, expect } = require('@playwright/test');

const TEST_URL = 'https://aapduimdllxsqgohmnad.supabase.co';
const TEST_KEY = process.env.SUPABASE_TEST_PUBLISHABLE_KEY || '';

const qa = {
  manager: { email: process.env.QA_MANAGER_EMAIL, password: process.env.QA_MANAGER_PASSWORD },
  employee: { email: process.env.QA_EMPLOYEE_EMAIL || 'ahmadkhadra242@gmail.com', password: process.env.QA_EMPLOYEE_PASSWORD },
  admin: { email: process.env.QA_ADMIN_EMAIL || 'sniber699@gmail.com', password: process.env.QA_ADMIN_PASSWORD },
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
    const employeeToken = await signIn(request, qa.employee);
    const adminToken = await signIn(request, qa.admin);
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
          // The database trigger assigns active office employees automatically.
          // Do not submit protected office_id / assigned_to columns from the client.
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
      // The raw Storage REST endpoint may return a path relative to the Storage service
      // ("/object/sign/..."); normalize it to the project Storage API origin.
      const signedUrlObject = new URL(signedPath, TEST_URL);
      if (signedUrlObject.pathname.startsWith('/object/sign/')) {
        signedUrlObject.pathname = `/storage/v1${signedUrlObject.pathname}`;
      }
      const preview = await request.get(signedUrlObject.toString(), {
        headers: { apikey: TEST_KEY },
      });
      expect(preview.status()).toBe(200);
      expect(Buffer.from(await preview.body()).equals(imageBytes)).toBe(true);

      const publish = await request.post(`${TEST_URL}/functions/v1/admin-api`, {
        headers: { ...authHeaders(adminToken), 'Content-Type': 'application/json' },
        data: { action: 'set_listing_status', listing_id: listingId, status: 'published' },
      });
      expect(publish.status()).toBe(200);
      const publishBody = await publish.json();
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

});

// This isolated test needs only one QA office-manager account. It exercises
// the real Storage API without relying on the full three-role identity set.
test.describe('Office asset Storage lifecycle (isolated QA project)', () => {
  test.skip(!qa.manager.email || !qa.manager.password, 'Configure QA_MANAGER_EMAIL and QA_MANAGER_PASSWORD in CI secrets.');

  test.beforeEach(() => {
    assertIsolatedTestConfig();
  });

  test('office manager can upload, publicly read, and delete an office identity image', async ({ request }) => {
    const token = await signIn(request, qa.manager);
    const authHeaders = { apikey: TEST_KEY, Authorization: `Bearer ${token}` };
    const dashboardResponse = await invoke(request, 'manager-api', 'get_dashboard', token);
    expect(dashboardResponse.status(), 'QA manager must have an active office').toBe(200);
    const dashboard = await dashboardResponse.json();
    const officeId = dashboard.office?.id;
    expect(officeId, 'QA manager dashboard must return its office ID').toBeTruthy();

    const imagePath = `${officeId}/${require('node:crypto').randomUUID()}.png`;
    const imageBytes = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    );
    const publicUrl = `${TEST_URL}/storage/v1/object/public/office-assets/${imagePath}`;
    let uploaded = false;

    try {
      const upload = await request.post(
        `${TEST_URL}/storage/v1/object/office-assets/${imagePath}`,
        {
          headers: { ...authHeaders, 'Content-Type': 'image/png', 'x-upsert': 'false' },
          data: imageBytes,
        },
      );
      expect([200, 201], 'Active office manager must be allowed to upload an office asset').toContain(upload.status());
      uploaded = true;

      const publicRead = await request.get(publicUrl);
      expect(publicRead.status(), 'Office asset must be publicly readable').toBe(200);
      expect(Buffer.from(await publicRead.body()).equals(imageBytes)).toBe(true);

      const remove = await request.delete(
        `${TEST_URL}/storage/v1/object/office-assets`,
        {
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          data: { prefixes: [imagePath] },
        },
      );
      expect([200, 204], 'Office manager must be allowed to delete their office asset').toContain(remove.status());
      const fileName = imagePath.split('/').pop();
      const listedAfterDelete = await request.post(
        `${TEST_URL}/storage/v1/object/list/office-assets`,
        {
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          data: { prefix: `${officeId}/`, limit: 100, offset: 0, search: fileName },
        },
      );
      expect(listedAfterDelete.status(), 'Office manager must be able to verify the deleted asset is absent from Storage').toBe(200);
      const remainingObjects = await listedAfterDelete.json();
      expect(
        remainingObjects.some((object) => object.name === fileName || object.name.endsWith(`/${fileName}`)),
        'Deleted office asset must no longer exist in the Storage object listing',
      ).toBe(false);

      // Public URLs may be served from a CDN cache after deletion; verify the Storage
      // origin metadata instead of treating a cached public GET as proof of persistence.
      uploaded = false;
    } finally {
      if (uploaded) {
        const cleanup = await request.delete(
          `${TEST_URL}/storage/v1/object/office-assets`,
          {
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            data: { prefixes: [imagePath] },
          },
        );
        expect([200, 204, 404], 'QA office asset must be cleaned up').toContain(cleanup.status());
      }
    }
  });
});


// Exercise the real office-manager page and public office profile using only the isolated QA project.
// Existing logo/cover bytes are backed up and restored because the UI intentionally removes replaced assets.
test.describe('Office manager branding UI (isolated QA project)', () => {
  test.skip(!credentialsReady, 'Configure all isolated QA role credentials in CI secrets.');

  test.beforeEach(() => {
    assertIsolatedTestConfig();
  });

  test('manager saves logo and cover and the public office page renders both', async ({ page, request }) => {
    const managerToken = await signIn(request, qa.manager);
    const authHeaders = { apikey: TEST_KEY, Authorization: `Bearer ${managerToken}` };
    const dashboardResponse = await invoke(request, 'manager-api', 'get_dashboard', managerToken);
    expect(dashboardResponse.status()).toBe(200);
    const dashboard = await dashboardResponse.json();
    const office = dashboard.office;
    expect(office?.id).toBeTruthy();
    expect(office?.slug).toBeTruthy();
    expect(office?.logo_url).toBeTruthy();
    expect(office?.cover_url).toBeTruthy();

    const assetMarker = '/storage/v1/object/public/office-assets/';
    const getAssetPath = (url) => {
      const pathname = new URL(url).pathname;
      const index = pathname.indexOf(assetMarker);
      if (index < 0) throw new Error('QA office asset URL is not in the expected bucket.');
      return decodeURIComponent(pathname.slice(index + assetMarker.length));
    };
    const oldAssets = [];
    for (const url of [office.logo_url, office.cover_url]) {
      const response = await request.get(url);
      expect(response.status(), 'Existing QA office branding must be backed up before replacement').toBe(200);
      oldAssets.push({
        path: getAssetPath(url),
        url,
        bytes: await response.body(),
        contentType: (response.headers()['content-type'] || 'image/jpeg').split(';')[0],
      });
    }

    const newPaths = [];
    const storageMarker = '/storage/v1/object/office-assets/';
    page.on('request', (req) => {
      if (req.method() !== 'POST') return;
      const pathname = new URL(req.url()).pathname;
      const index = pathname.indexOf(storageMarker);
      if (index < 0) return;
      const path = decodeURIComponent(pathname.slice(index + storageMarker.length));
      if (path.startsWith(`${office.id}/`) && !newPaths.includes(path)) newPaths.push(path);
    });

    // Analytics are not part of this test; do not create persistent visitor events.
    await page.route('**/rest/v1/site_visits**', route => route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: '[]',
    }));

    const testPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
      'base64',
    );
    let cleanupErrors = [];

    try {
      await page.goto('/office-manager.html', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#login')).toBeVisible();
      await page.locator('#email').fill(qa.manager.email);
      await page.locator('#password').fill(qa.manager.password);
      await page.locator('#loginBtn').click();
      await expect(page.locator('#managerPanels')).toBeVisible({ timeout: 20_000 });
      await expect(page.locator('#officeName')).toHaveValue(office.name);

      await page.locator('#logoFile').setInputFiles({
        name: 'qa-office-logo.png',
        mimeType: 'image/png',
        buffer: testPng,
      });
      await page.locator('#coverFile').setInputFiles({
        name: 'qa-office-cover.png',
        mimeType: 'image/png',
        buffer: testPng,
      });

      const updateResponsePromise = page.waitForResponse(response =>
        response.url().includes('/functions/v1/manager-api')
        && response.request().method() === 'POST'
        && String(response.request().postData() || '').includes('"action":"update_office"'),
      );
      await page.locator('#saveOffice').click();
      const updateResponse = await updateResponsePromise;
      expect(updateResponse.status(), 'Office manager UI must save branding through manager-api').toBe(200);
      await expect(page.locator('#pageMsg')).toContainText('تم حفظ بيانات المكتب');
      expect(newPaths).toHaveLength(2);

      const newLogoUrl = await page.locator('#officeLogoPreview').getAttribute('src');
      const newCoverUrl = await page.locator('#officeCoverPreview').getAttribute('src');
      expect(newLogoUrl).toContain('/storage/v1/object/public/office-assets/');
      expect(newCoverUrl).toContain('/storage/v1/object/public/office-assets/');

      await page.goto(`/office.html?slug=${encodeURIComponent(office.slug)}`, { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#profile')).toContainText(office.name);
      await expect(page.locator('#profile .logo')).toHaveAttribute('src', newLogoUrl);
      const coverStyle = await page.locator('#profile .cover').getAttribute('style');
      expect(coverStyle).toContain(newCoverUrl);
      const [logoRead, coverRead] = await Promise.all([
        request.get(newLogoUrl),
        request.get(newCoverUrl),
      ]);
      expect(logoRead.status()).toBe(200);
      expect(coverRead.status()).toBe(200);
      expect(await page.locator('#profile .logo').evaluate(img => img.complete && img.naturalWidth > 0)).toBe(true);

      // Verify rollback cleanup when the image upload succeeds but office validation rejects the profile update.
      await page.goto('/office-manager.html', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('#managerPanels')).toBeVisible({ timeout: 20_000 });
      const failedUploadStart = newPaths.length;
      await page.locator('#officeSlug').fill('invalid slug!');
      await page.locator('#logoFile').setInputFiles({
        name: 'qa-office-logo-rollback.png',
        mimeType: 'image/png',
        buffer: testPng,
      });
      const rejectedUpdatePromise = page.waitForResponse(response =>
        response.url().includes('/functions/v1/manager-api')
        && response.request().method() === 'POST'
        && String(response.request().postData() || '').includes('"action":"update_office"'),
      );
      await page.locator('#saveOffice').click();
      const rejectedUpdate = await rejectedUpdatePromise;
      expect(rejectedUpdate.status(), 'Invalid office slug must be rejected after the temporary image upload').toBe(400);
      await expect(page.locator('#pageMsg')).toContainText('رابط المكتب يجب أن يحتوي');
      expect(newPaths).toHaveLength(failedUploadStart + 1);
      const failedPath = newPaths[failedUploadStart];
      const failedFileName = failedPath.split('/').pop();
      const rollbackListing = await request.post(
        `${TEST_URL}/storage/v1/object/list/office-assets`,
        {
          headers: { ...authHeaders, 'Content-Type': 'application/json' },
          data: { prefix: `${office.id}/`, limit: 100, offset: 0, search: failedFileName },
        },
      );
      expect(rollbackListing.status()).toBe(200);
      const rollbackObjects = await rollbackListing.json();
      expect(
        rollbackObjects.some(object => object.name === failedFileName || object.name.endsWith(`/${failedFileName}`)),
        'Failed office profile save must remove its newly uploaded image',
      ).toBe(false);
    } finally {
      // Restore the original objects first because the UI removes replaced objects after a successful save.
      for (const asset of oldAssets) {
        const encodedPath = asset.path.split('/').map(encodeURIComponent).join('/');
        const restore = await request.post(
          `${TEST_URL}/storage/v1/object/office-assets/${encodedPath}`,
          {
            headers: { ...authHeaders, 'Content-Type': asset.contentType, 'x-upsert': 'true' },
            data: asset.bytes,
          },
        );
        if (![200, 201].includes(restore.status())) cleanupErrors.push(`restore ${asset.path}: HTTP ${restore.status()}`);
      }

      const restoreOffice = await request.post(`${TEST_URL}/functions/v1/manager-api`, {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        data: {
          action: 'update_office',
          name: office.name,
          slug: office.slug,
          description: office.description || '',
          contact_phone: office.contact_phone || '',
          whatsapp: office.whatsapp || '',
          logo_url: office.logo_url,
          cover_url: office.cover_url,
        },
      });
      if (restoreOffice.status() !== 200) cleanupErrors.push(`restore office profile: HTTP ${restoreOffice.status()}`);

      // Reconcile against the authoritative Storage listing, not only request events.
      // This also cleans orphaned test uploads left by an interrupted/overlapping prior run.
      const keepPaths = new Set([office.logo_url, office.cover_url].filter(Boolean).map(getAssetPath));
      const listOfficeAssets = () => request.post(`${TEST_URL}/storage/v1/object/list/office-assets`, {
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        data: { prefix: `${office.id}/`, limit: 100, offset: 0 },
      });
      const beforeCleanup = await listOfficeAssets();
      if (beforeCleanup.status() !== 200) {
        cleanupErrors.push(`list office assets before cleanup: HTTP ${beforeCleanup.status()}`);
      } else {
        const listed = await beforeCleanup.json();
        const orphanPaths = listed.map(object => {
          const name = String(object.name || '');
          return name.startsWith(`${office.id}/`) ? name : `${office.id}/${name}`;
        }).filter(path => !keepPaths.has(path));
        if (orphanPaths.length) {
          const remove = await request.delete(`${TEST_URL}/storage/v1/object/office-assets`, {
            headers: { ...authHeaders, 'Content-Type': 'application/json' },
            data: { prefixes: orphanPaths },
          });
          if (![200, 204].includes(remove.status())) cleanupErrors.push(`remove orphan office assets: HTTP ${remove.status()}`);
        }
        const afterCleanup = await listOfficeAssets();
        if (afterCleanup.status() !== 200) {
          cleanupErrors.push(`verify office asset cleanup: HTTP ${afterCleanup.status()}`);
        } else {
          const remaining = await afterCleanup.json();
          const remainingPaths = remaining.map(object => {
            const name = String(object.name || '');
            return name.startsWith(`${office.id}/`) ? name : `${office.id}/${name}`;
          });
          if (remainingPaths.length !== keepPaths.size || remainingPaths.some(path => !keepPaths.has(path))) {
            cleanupErrors.push(`office asset folder not restored exactly: ${remainingPaths.join(', ')}`);
          }
        }
      }
      expect(cleanupErrors, 'The QA office branding fixture and uploaded images must be fully restored/removed').toEqual([]);
    }
  });
});


test.describe('Auth email flow UI (email delivery is mocked; no messages are sent)', () => {
  async function stubPublicSite(page) {
    await page.route('**/rest/v1/site_settings**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: 'null',
    }));
    await page.route('**/rest/v1/site_visits**', route => route.fulfill({
      status: 201, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/rest/v1/listings**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/rest/v1/offices**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: '[]',
    }));
  }

  test('signup requests email confirmation and uses the exact site root redirect', async ({ page }) => {
    await stubPublicSite(page);
    let signupRequest;
    await page.route('**/auth/v1/signup**', async route => {
      signupRequest = {
        url: route.request().url(),
        body: route.request().postDataJSON(),
      };
      const now = new Date().toISOString();
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          id: '11111111-1111-4111-8111-111111111111',
          aud: 'authenticated',
          role: 'authenticated',
          email: 'qa-auth-signup@example.invalid',
          email_confirmed_at: null,
          confirmation_sent_at: now,
          created_at: now,
          updated_at: now,
          app_metadata: { provider: 'email', providers: ['email'] },
          user_metadata: {},
          identities: [],
        }),
      });
    });

    await page.goto('/');
    await page.waitForFunction(() => typeof openAuth === 'function' && sb !== null);
    await page.evaluate(() => openAuth());
    await page.locator('#toggleAuth').click();
    await page.locator('#email').fill('qa-auth-signup@example.invalid');
    await page.locator('#password').fill('QA-Signup-Pass-2026!');
    await page.locator('#authSubmit').click();

    await expect(page.locator('#authMessage')).toContainText('تحقق من بريدك الإلكتروني');
    expect(signupRequest).toBeTruthy();
    expect(signupRequest.body.email).toBe('qa-auth-signup@example.invalid');
    expect(new URL(signupRequest.url).searchParams.get('redirect_to')).toBe(`${new URL(page.url()).origin}/`);
  });

  test('password reset requests the configured recovery return URL', async ({ page }) => {
    await stubPublicSite(page);
    let recoveryRequest;
    await page.route('**/auth/v1/recover**', async route => {
      recoveryRequest = {
        url: route.request().url(),
        body: route.request().postDataJSON(),
      };
      await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
    });

    await page.goto('/');
    await page.waitForFunction(() => typeof openAuth === 'function' && sb !== null);
    await page.evaluate(() => openAuth());
    await page.locator('#email').fill('qa-auth-recovery@example.invalid');
    await page.locator('#forgotBtn').click();

    await expect(page.locator('#authMessage')).toContainText('تم طلب إرسال رابط الاستعادة');
    expect(recoveryRequest).toBeTruthy();
    expect(recoveryRequest.body.email).toBe('qa-auth-recovery@example.invalid');
    expect(new URL(recoveryRequest.url).searchParams.get('redirect_to')).toBe(`${new URL(page.url()).origin}/`);
  });

  test('PASSWORD_RECOVERY event is captured even while maintenance check is pending', async ({ page }) => {
    const user = {
      id: '22222222-2222-4222-8222-222222222222',
      aud: 'authenticated',
      role: 'authenticated',
      email: 'qa-auth-recovery@example.invalid',
      app_metadata: { provider: 'email', providers: ['email'] },
      user_metadata: {},
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const token = [
      encode({ alg: 'HS256', typ: 'JWT' }),
      encode({
        sub: user.id,
        aud: 'authenticated',
        role: 'authenticated',
        email: user.email,
        iat: now,
        exp: now + 3600,
        app_metadata: user.app_metadata,
        user_metadata: user.user_metadata,
      }),
      'qa-test-signature',
    ].join('.');
    let passwordUpdate;

    await page.route('**/rest/v1/site_settings**', async route => {
      await new Promise(resolve => setTimeout(resolve, 1200));
      await route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
    });
    await page.route('**/rest/v1/site_visits**', route => route.fulfill({
      status: 201, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/rest/v1/profiles**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/rest/v1/listings**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/rest/v1/offices**', route => route.fulfill({
      status: 200, contentType: 'application/json', body: '[]',
    }));
    await page.route('**/auth/v1/user**', async route => {
      if (route.request().method() !== 'GET') {
        passwordUpdate = {
          method: route.request().method(),
          body: route.request().postDataJSON(),
        };
      }
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) });
    });

    await page.goto(`/#access_token=${token}&expires_in=3600&refresh_token=qa-refresh-token&token_type=bearer&type=recovery`);
    await expect(page.locator('#recoveryPanel')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('#authForm')).toBeHidden();
    await page.locator('#newPassword').fill('QA-New-Password-2026!');
    await page.locator('#recoveryPanel form button').click();
    await expect(page.locator('#authMessage')).toContainText('تم تغيير كلمة المرور بنجاح');
    expect(passwordUpdate?.method).toBe('PUT');
    expect(passwordUpdate?.body?.password).toBe('QA-New-Password-2026!');
    expect(passwordUpdate?.body?.code_challenge).toBeNull();
    expect(passwordUpdate?.body?.code_challenge_method).toBeNull();
  });
});

test.describe('Admin resend-confirmation authorization', () => {
  test.skip(!credentialsReady, 'Configure isolated QA role credentials to test the admin resend boundary.');

  test('office manager cannot trigger an account confirmation email', async ({ request }) => {
    const token = await signIn(request, qa.manager);
    const response = await request.post(`${TEST_URL}/functions/v1/admin-api`, {
      headers: {
        apikey: TEST_KEY,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      data: {
        action: 'resend_confirmation',
        email: 'qa-no-send@example.invalid',
      },
    });
    expect(response.status(), 'A manager must not be able to trigger platform account emails').toBe(403);
  });
});
