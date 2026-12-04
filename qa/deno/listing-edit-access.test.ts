import { resolveListingEditScope } from "../../supabase/functions/manager-api/listing-edit-access.ts";

function assertEquals(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) {
    throw new Error(`${label}: expected ${String(expected)}, received ${String(actual)}`);
  }
}

const base = {
  userId: "employee-a",
  listingOwnerId: "employee-a",
  listingOfficeId: "office-a",
  listingAssigneeId: "employee-a",
  listingStatus: "pending",
  isPlatformAdmin: false,
  activeEmployee: true,
  activeEmployeeOfficeId: "office-a",
};

Deno.test("personal owner can edit their own personal listing", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    listingOfficeId: null,
    listingAssigneeId: null,
  }), "personal", "personal owner scope");
});

Deno.test("active employee can edit a listing assigned to them in the same office", () => {
  assertEquals(resolveListingEditScope(base), "office_employee", "assigned employee scope");
});

Deno.test("previous assignee cannot edit after the listing is reassigned", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    listingAssigneeId: "employee-b",
  }), null, "previous assignee scope");
});

Deno.test("employee cannot edit a listing assigned in another office", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    listingOfficeId: "office-b",
    activeEmployeeOfficeId: "office-a",
  }), null, "cross-office scope");
});

Deno.test("suspended or inactive employee membership cannot edit", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    activeEmployee: false,
    activeEmployeeOfficeId: null,
  }), null, "inactive employee scope");
});

Deno.test("office manager cannot use the employee-only edit route", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    activeEmployee: false,
    activeEmployeeOfficeId: null,
  }), null, "manager through employee route");
});

Deno.test("platform admin can edit a pending office listing", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    isPlatformAdmin: true,
  }), "platform_admin", "admin pending office listing scope");
});

Deno.test("platform admin cannot edit a published listing through the pending moderation route", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    isPlatformAdmin: true,
    listingStatus: "published",
  }), null, "admin published listing scope");
});

Deno.test("platform admin can edit another user's pending personal listing", () => {
  assertEquals(resolveListingEditScope({
    ...base,
    userId: "platform-admin",
    listingOwnerId: "original-owner",
    listingOfficeId: null,
    listingAssigneeId: null,
    isPlatformAdmin: true,
    activeEmployee: false,
    activeEmployeeOfficeId: null,
  }), "platform_admin", "admin pending personal listing scope");
});
