import { describe, expect, it } from "vitest";
import { serializeTrackedOrder } from "../../supabase/functions/_shared/orderTracking";

const order = {
  user_id: "customer-123",
  order_id: "ALE-ORDER-456",
  status: "shipped",
  created_at: "2026-11-27T10:00:00.000Z",
  items: [{ name: "Watch", quantity: 1, price: 250 }],
  total: "250.00",
  shipping_info: { firstName: "Sam", lastName: "Customer", phone: "+212600000000", address: "Private address" },
};

describe("order tracking privacy", () => {
  it("returns only status information to guest visitors", () => {
    const guest = serializeTrackedOrder(order, null);
    expect(guest).toEqual({
      order_id: "ALE-ORDER-456",
      status: "shipped",
      created_at: "2026-11-27T10:00:00.000Z",
      is_owner: false,
    });
    expect(guest).not.toHaveProperty("items");
    expect(guest).not.toHaveProperty("shipping_info");
  });

  it("returns order details only to the signed-in order owner", () => {
    const owner = serializeTrackedOrder(order, "customer-123");
    expect(owner).toMatchObject({ is_owner: true, items: order.items, total: 250, shipping_info: order.shipping_info });
    expect(serializeTrackedOrder(order, "someone-else")).toMatchObject({ is_owner: false, status: "shipped" });
  });
});