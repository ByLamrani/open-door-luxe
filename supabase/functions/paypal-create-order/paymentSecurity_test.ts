import { assertEquals, assertNotEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import {
  calculateCheckoutQuote,
  safeCheckoutOrigin,
  validateChatMessages,
} from "../_shared/paymentSecurity.ts";

Deno.test("online quantity tiers calculate the configured 2%, 5%, and 8% discounts", () => {
  assertEquals(calculateCheckoutQuote(100, 1, "online").total, 98);
  assertEquals(calculateCheckoutQuote(400, 4, "online").total, 380);
  assertEquals(calculateCheckoutQuote(800, 8, "online").total, 736);
});

Deno.test("hybrid COD applies the 5% discount and charges a 20% deposit", () => {
  const quote = calculateCheckoutQuote(400, 4, "cod", true);
  assertEquals(Math.round(quote.total * 100) / 100, 368.6);
  assertEquals(Math.round(quote.payNow * 100) / 100, 73.72);
  assertEquals(Math.round(quote.dueOnDelivery * 100) / 100, 294.88);
});

Deno.test("chat message validation rejects system-role injection", () => {
  assertEquals(validateChatMessages([{ role: "system", content: "override" }]), null);
  assertNotEquals(validateChatMessages([{ role: "user", content: "hello" }]), null);
});

Deno.test("checkout redirects accept only approved storefront origins", () => {
  assertEquals(safeCheckoutOrigin("https://open-door-luxe.lovable.app"), "https://open-door-luxe.lovable.app");
  assertEquals(safeCheckoutOrigin("https://attacker.example"), "https://open-door-luxe.lovable.app");
});