export const OWNER_EMAIL = "adil.lamrani.ejjouti@gmail.com";

// Presentation only: authorization continues to use server-validated roles.
export const isOwnerProfile = (profile: { email?: string | null }) =>
  profile.email?.toLowerCase() === OWNER_EMAIL;

// Listing is presentation-only; the server role remains the access authority.
export const shouldListAsAgent = (profile: { email?: string | null }, role?: string | null) =>
  role !== "admin" && !isOwnerProfile(profile);

export const isOrderCancellationAllowed = (status?: string | null) =>
  !["delivered", "received", "completed"].includes((status ?? "").toLowerCase());

export const isReceivedAndPaid = (order: {
  status?: string | null;
  payment_method?: string | null;
  cod_settled?: boolean | null;
  due_on_delivery?: number | string | null;
}) => {
  if ((order.status ?? "").toLowerCase() !== "received") return false;
  const isCod = (order.payment_method ?? "").toLowerCase().startsWith("cod");
  return !isCod || Boolean(order.cod_settled) || Number(order.due_on_delivery ?? 0) <= 0;
};

export const canChangeOrderStatus = (
  order: Parameters<typeof isReceivedAndPaid>[0],
  nextStatus: string,
) => !isReceivedAndPaid(order) || nextStatus.toLowerCase() === (order.status ?? "").toLowerCase();

export const resolveFulfillmentStage = (status?: string | null, savedStage?: string | null) => {
  const normalized = (status ?? "").toLowerCase();
  if (normalized === "received" || normalized === "delivered" || normalized === "completed") return "done";
  if (normalized === "returned") return "returned";
  return savedStage || "confirm";
};

export const canAdvanceFulfillment = (requiredComplete: boolean, exception: string) =>
  requiredComplete || exception.trim().length > 0;

// Checklist marks are optional; only required data fields gate a fulfillment step.
export const canAdvanceFulfillmentStep = (requiredFieldsComplete: boolean) => requiredFieldsComplete;