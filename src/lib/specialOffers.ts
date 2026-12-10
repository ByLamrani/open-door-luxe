import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface SpecialOffer {
  id: string;
  title: string;
  occasion?: string | null;
  description?: string | null;
  discount_pct: number | string;
  starts_at?: string | null;
  ends_at?: string | null;
  is_active: boolean;
  target_categories?: string[] | null;
  target_subcategories?: string[] | null;
  target_products?: string[] | null;
}

export interface OfferProduct {
  id: string;
  category?: string | null;
  subcategory?: string | null;
}

export const isSpecialOfferAvailable = (offer: SpecialOffer, at = new Date()) => {
  if (!offer.is_active) return false;
  const startsAt = offer.starts_at ? new Date(offer.starts_at).getTime() : 0;
  const endsAt = offer.ends_at ? new Date(offer.ends_at).getTime() : Number.POSITIVE_INFINITY;
  const now = at.getTime();
  return Number.isFinite(startsAt) && startsAt <= now && now <= endsAt;
};

export const matchesSpecialOffer = (offer: SpecialOffer, product: OfferProduct) => {
  const categories = offer.target_categories ?? [];
  const subcategories = offer.target_subcategories ?? [];
  const productIds = offer.target_products ?? [];
  if (!categories.length && !subcategories.length && !productIds.length) return true;

  const categoryMatch = Boolean(product.category && categories.includes(product.category));
  const subcategoryKey = product.category && product.subcategory
    ? `${product.category} / ${product.subcategory}`
    : "";
  const subcategoryMatch = Boolean(subcategoryKey && subcategories.includes(subcategoryKey));
  const productMatch = productIds.includes(String(product.id));
  return categoryMatch || subcategoryMatch || productMatch;
};

export const bestSpecialOfferForProduct = (
  offers: SpecialOffer[],
  product: OfferProduct,
  at = new Date(),
) => offers
  .filter((offer) => isSpecialOfferAvailable(offer, at) && matchesSpecialOffer(offer, product))
  .sort((a, b) => Number(b.discount_pct) - Number(a.discount_pct))[0] ?? null;

export const priceWithSpecialOffer = (price: number, offer?: SpecialOffer | null) => {
  if (!offer) return price;
  const percentage = Math.min(100, Math.max(0, Number(offer.discount_pct) || 0));
  return Math.max(0, price * (1 - percentage / 100));
};

export const useActiveSpecialOffers = () => useQuery({
  queryKey: ["special-offers", "active"],
  queryFn: async () => {
    const { data, error } = await supabase
      .from("special_offers" as any)
      .select("id,title,occasion,description,discount_pct,starts_at,ends_at,is_active,target_categories,target_subcategories,target_products")
      .eq("is_active", true);
    if (error) throw error;
    return ((data as unknown as SpecialOffer[]) ?? []).filter((offer) => isSpecialOfferAvailable(offer));
  },
  staleTime: 60_000,
});