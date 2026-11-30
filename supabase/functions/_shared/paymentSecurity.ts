export type PricingMethod = "online" | "cod";

export interface CheckoutQuote {
  subtotal: number;
  units: number;
  tierRate: number;
  tierDiscount: number;
  advanceDiscount: number;
  totalDiscount: number;
  total: number;
  payNow: number;
  dueOnDelivery: number;
}

export function calculateCheckoutQuote(
  subtotal: number,
  units: number,
  method: PricingMethod,
  advance = false,
): CheckoutQuote {
  if (!Number.isFinite(subtotal) || subtotal < 0) throw new Error("Invalid subtotal");
  if (!Number.isInteger(units) || units < 1) throw new Error("Invalid item count");

  const tierRate = units <= 3
    ? (method === "online" ? 0.02 : 0)
    : units <= 7
    ? (method === "online" ? 0.05 : 0.03)
    : (method === "online" ? 0.08 : 0.06);
  const tierDiscount = subtotal * tierRate;
  const afterTier = subtotal - tierDiscount;
  const advanceDiscount = method === "cod" && advance ? afterTier * 0.05 : 0;
  const total = Math.max(0, afterTier - advanceDiscount);
  const payNow = method === "cod" && advance ? total * 0.2 : total;

  return {
    subtotal,
    units,
    tierRate,
    tierDiscount,
    advanceDiscount,
    totalDiscount: tierDiscount + advanceDiscount,
    total,
    payNow,
    dueOnDelivery: total - payNow,
  };
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export function validateChatMessages(value: unknown): ChatMessage[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > 30) return null;

  const messages: ChatMessage[] = [];
  let totalLength = 0;
  for (const entry of value) {
    if (!entry || typeof entry !== "object") return null;
    const role = (entry as Record<string, unknown>).role;
    const content = (entry as Record<string, unknown>).content;
    if (role !== "user" && role !== "assistant") return null;
    if (typeof content !== "string" || content.trim().length === 0 || content.length > 4000) return null;
    totalLength += content.length;
    if (totalLength > 16000) return null;
    messages.push({ role, content: content.trim() });
  }
  return messages;
}

const ALLOWED_CHECKOUT_ORIGINS = new Set([
  "https://open-door-luxe.lovable.app",
  "https://id-preview--fedfdaac-5f98-4313-9681-0ea8b31bd603.lovable.app",
  "https://preview--open-door-luxe.lovable.app",
]);

export function safeCheckoutOrigin(origin: string | null): string {
  if (!origin) return "https://open-door-luxe.lovable.app";
  try {
    const parsed = new URL(origin);
    if (parsed.origin !== origin || !ALLOWED_CHECKOUT_ORIGINS.has(parsed.origin)) {
      return "https://open-door-luxe.lovable.app";
    }
    return parsed.origin;
  } catch {
    return "https://open-door-luxe.lovable.app";
  }
}