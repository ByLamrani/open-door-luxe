import { describe, expect, it } from "vitest";
import { bestSpecialOfferForProduct, isSpecialOfferAvailable, matchesSpecialOffer, priceWithSpecialOffer, type SpecialOffer } from "@/lib/specialOffers";
import { createOrderReference } from "@/lib/orderReference";

const product = { id: "watch-1", category: "Watches", subcategory: "For Men" };
const offer = (overrides: Partial<SpecialOffer> = {}): SpecialOffer => ({
  id: "offer-1",
  title: "Seasonal offer",
  discount_pct: 10,
  starts_at: "2026-01-01T00:00:00.000Z",
  ends_at: "2027-01-01T00:00:00.000Z",
  is_active: true,
  target_categories: [],
  target_subcategories: [],
  target_products: [],
  ...overrides,
});

describe("storefront special offers", () => {
  it("applies an untargeted offer to every product", () => {
    expect(matchesSpecialOffer(offer(), product)).toBe(true);
  });

  it("matches selected category, sub-category, or product targets", () => {
    expect(matchesSpecialOffer(offer({ target_categories: ["Watches"] }), product)).toBe(true);
    expect(matchesSpecialOffer(offer({ target_subcategories: ["Watches / For Men"] }), product)).toBe(true);
    expect(matchesSpecialOffer(offer({ target_products: ["watch-1"] }), product)).toBe(true);
    expect(matchesSpecialOffer(offer({ target_categories: ["Fragrances"] }), product)).toBe(false);
  });

  it("only considers currently active offers and picks the largest matching discount", () => {
    const now = new Date("2026-12-09T12:00:00.000Z");
    const valid = offer({ discount_pct: 12, target_categories: ["Watches"] });
    expect(isSpecialOfferAvailable(valid, now)).toBe(true);
    expect(isSpecialOfferAvailable(offer({ is_active: false }), now)).toBe(false);
    expect(isSpecialOfferAvailable(offer({ starts_at: "2027-01-01T00:00:00.000Z" }), now)).toBe(false);
    expect(isSpecialOfferAvailable(offer({ ends_at: "2026-01-01T00:00:00.000Z" }), now)).toBe(false);
    expect(bestSpecialOfferForProduct([offer({ discount_pct: 5 }), valid], product, now)?.discount_pct).toBe(12);
  });

  it("calculates offer prices without allowing discounts above the item price", () => {
    expect(priceWithSpecialOffer(100, offer({ discount_pct: 15 }))).toBe(85);
    expect(priceWithSpecialOffer(100, offer({ discount_pct: 150 }))).toBe(0);
  });
});

describe("order references", () => {
  it("uses the LX prefix, a cryptographic UUID source, and the requested 3 suffix", () => {
    expect(createOrderReference(() => "123e4567-e89b-12d3-a456-426614174000")).toBe("LX-123E4567E89B12D3A4564266141740003");
  });
});