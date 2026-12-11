import { describe, expect, it } from "vitest";
import { canAdvanceFulfillment, canAdvanceFulfillmentStep, canChangeOrderStatus, isOrderCancellationAllowed, isOwnerProfile, isReceivedAndPaid, resolveFulfillmentStage, shouldListAsAgent } from "@/lib/backofficeRules";

describe("BackOffice requirements", () => {
  it("allows an unavailable fulfillment check with a recorded reason", () => {
    expect(canAdvanceFulfillment(false, "Courier selected by customer later")).toBe(true);
    expect(canAdvanceFulfillment(false, "   ")).toBe(false);
    expect(canAdvanceFulfillment(true, "")).toBe(true);
  });

  it("does not require optional checklist boxes to be checked", () => {
    expect(canAdvanceFulfillmentStep(true)).toBe(true);
    expect(canAdvanceFulfillmentStep(false)).toBe(false);
  });
  it("keeps Adil out of the agent listing without hiding other agents", () => {
    const profiles = [{ email: "adil.lamrani.ejjouti@gmail.com" }, { email: "agent@example.com" }];
    expect(profiles.filter((profile) => !isOwnerProfile(profile))).toEqual([{ email: "agent@example.com" }]);
    expect(shouldListAsAgent(profiles[0], "admin")).toBe(false);
    expect(shouldListAsAgent(profiles[1], "moderator")).toBe(true);
  });

  it("locks cancellation after an order has been received by the customer", () => {
    expect(isOrderCancellationAllowed("received")).toBe(false);
    expect(isOrderCancellationAllowed("delivered")).toBe(false);
    expect(isOrderCancellationAllowed("processing")).toBe(true);
  });

  it("locks a received and paid order and reconciles its fulfillment process", () => {
    const order = { status: "received", payment_method: "cod", cod_settled: true, due_on_delivery: 0 };
    expect(isReceivedAndPaid(order)).toBe(true);
    expect(canChangeOrderStatus(order, "processing")).toBe(false);
    expect(canChangeOrderStatus(order, "received")).toBe(true);
    expect(resolveFulfillmentStage("received", "confirm")).toBe("done");
  });

  it("does not lock an unpaid COD order just because it is marked received", () => {
    expect(isReceivedAndPaid({ status: "received", payment_method: "cod", cod_settled: false, due_on_delivery: 250 })).toBe(false);
  });
});