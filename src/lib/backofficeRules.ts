export const OWNER_EMAIL = "adil.lamrani.ejjouti@gmail.com";

// Presentation only: authorization continues to use server-validated roles.
export const isOwnerProfile = (profile: { email?: string | null }) =>
  profile.email?.toLowerCase() === OWNER_EMAIL;

// Listing is presentation-only; the server role remains the access authority.
export const shouldListAsAgent = (profile: { email?: string | null }, role?: string | null) =>
  role !== "admin" && !isOwnerProfile(profile);

export const isOrderCancellationAllowed = (status?: string | null) =>
  !["delivered", "received", "completed"].includes((status ?? "").toLowerCase());

export const canAdvanceFulfillment = (requiredComplete: boolean, exception: string) =>
  requiredComplete || exception.trim().length > 0;

// Checklist marks are optional; only required data fields gate a fulfillment step.
export const canAdvanceFulfillmentStep = (requiredFieldsComplete: boolean) => requiredFieldsComplete;