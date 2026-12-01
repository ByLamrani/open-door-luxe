import { describe, expect, it } from "vitest";
import { canAdvanceFulfillment, canAdvanceFulfillmentStep, isOrderCancellationAllowed, isOwnerProfile, shouldListAsAgent } from "@/lib/backofficeRules";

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
});