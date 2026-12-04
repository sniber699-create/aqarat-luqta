export type ListingEditScope = "personal" | "office_employee" | "platform_admin";

export type ListingEditContext = {
  userId: string;
  listingOwnerId: string;
  listingOfficeId: string | null;
  listingAssigneeId: string | null;
  listingStatus: string;
  isPlatformAdmin: boolean;
  activeEmployee: boolean;
  activeEmployeeOfficeId: string | null;
};

export function resolveListingEditScope(context: ListingEditContext): ListingEditScope | null {
  if (context.listingOfficeId === null && context.listingOwnerId === context.userId) {
    return "personal";
  }

  if (context.isPlatformAdmin) {
    return context.listingStatus === "pending" ? "platform_admin" : null;
  }

  if (
    context.activeEmployee &&
    context.activeEmployeeOfficeId !== null &&
    context.activeEmployeeOfficeId === context.listingOfficeId &&
    context.listingAssigneeId === context.userId
  ) {
    return "office_employee";
  }

  return null;
}
