import { createClient } from "npm:@supabase/supabase-js@2";
import { calculateCheckoutQuote } from "../_shared/paymentSecurity.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});
const PAYPAL_BASE = Deno.env.get("PAYPAL_ENV") === "live"
  ? "https://api-m.paypal.com"
  : "https://api-m.sandbox.paypal.com";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

async function getAccessToken(): Promise<string> {
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID");
  const secret = Deno.env.get("PAYPAL_SECRET_KEY");
  if (!clientId || !secret) throw new Error("Payment provider unavailable");
  const response = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${clientId}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!response.ok) throw new Error("Payment provider unavailable");
  const data = await response.json();
  if (typeof data.access_token !== "string") throw new Error("Payment provider unavailable");
  return data.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!supabaseUrl || !serviceKey || !token) return json({ error: "Unauthorized" }, 401);
    const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Unauthorized" }, 401);

    let body: unknown;
    try { body = await req.json(); } catch { return json({ error: "Invalid request" }, 400); }
    const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const { orderId, mode } = input;
    if (typeof orderId !== "string" || orderId.length > 100 || !["topup", "subscription", "full", "deposit_20"].includes(String(mode))) {
      return json({ error: "Invalid payment request" }, 400);
    }

    const currency = typeof input.currency === "string" ? input.currency.toUpperCase() : "USD";
    if (currency !== "USD") return json({ error: "Unsupported payment currency" }, 400);
    let amount = 0;
    let topupId: string | null = null;
    let subscriptionId: string | null = null;
    let order: Record<string, any> | null = null;

    if (mode === "subscription") {
      const tier = input.subscriptionTier;
      const subscriptionPrices: Record<string, number> = { buyer_pro: 9, seller_pro: 20 };
      if (typeof tier !== "string" || !Object.prototype.hasOwnProperty.call(subscriptionPrices, tier)) {
        return json({ error: "Invalid subscription plan" }, 400);
      }
      amount = subscriptionPrices[tier];
      const { data: payment, error: paymentError } = await admin.from("subscription_payments").insert({
        user_id: authData.user.id,
        tier,
        amount,
        status: "pending",
      }).select("id").single();
      if (paymentError || !payment) return json({ error: "Could not start this subscription" }, 409);
      subscriptionId = payment.id;
    } else if (mode === "topup") {
      const requestedAmount = input.totalAmount;
      if (!UUID.test(orderId) || typeof requestedAmount !== "number" || !Number.isFinite(requestedAmount) || requestedAmount < 1 || requestedAmount > 5000) {
        return json({ error: "Invalid top-up amount" }, 400);
      }
      amount = Math.round(requestedAmount * 100) / 100;
      topupId = orderId;
      const { error: insertError } = await admin.from("wallet_topups").insert({
        id: topupId,
        user_id: authData.user.id,
        amount,
        currency,
        status: "pending",
      });
      if (insertError) return json({ error: "Could not start this top-up" }, 409);
    } else {
      const { data, error } = await admin.from("orders")
        .select("id, user_id, order_id, status, items, payment_method, paypal_order_id")
        .eq("order_id", orderId)
        .eq("user_id", authData.user.id)
        .maybeSingle();
      if (error || !data) return json({ error: "Order not found" }, 404);
      if (data.status !== "pending" || data.paypal_order_id) return json({ error: "Order is not payable" }, 409);
      if (mode === "deposit_20" && data.payment_method !== "cod_advance") return json({ error: "Deposit payment is not available" }, 400);
      if (mode === "full" && !["online", "paypal"].includes(data.payment_method)) return json({ error: "This order does not accept a full PayPal payment" }, 400);
      if (!Array.isArray(data.items) || data.items.length < 1 || data.items.length > 50) return json({ error: "Invalid order items" }, 400);

      const lines: Array<{ id: string; quantity: number }> = [];
      for (const item of data.items) {
        const id = item && typeof item.id === "string" ? item.id : "";
        const quantity = item?.quantity;
        if (!UUID.test(id) || !Number.isInteger(quantity) || quantity < 1 || quantity > 99) return json({ error: "Invalid order items" }, 400);
        lines.push({ id, quantity });
      }
      const productIds = [...new Set(lines.map((line) => line.id))];
      const { data: products, error: productError } = await admin.from("products")
        .select("id, price")
        .in("id", productIds);
      if (productError || !products || products.length !== productIds.length) return json({ error: "One or more products are unavailable" }, 400);
      const priceById = new Map(products.map((product) => [product.id, Number(product.price)]));
      let subtotal = 0;
      let units = 0;
      for (const line of lines) {
        const productPrice = priceById.get(line.id);
        if (productPrice === undefined || !Number.isFinite(productPrice) || productPrice < 0) return json({ error: "Invalid product price" }, 400);
        subtotal += productPrice * line.quantity;
        units += line.quantity;
      }
      const isDeposit = mode === "deposit_20";
      const quote = calculateCheckoutQuote(subtotal, units, isDeposit ? "cod" : "online", isDeposit);
      amount = Math.round((isDeposit ? quote.payNow : quote.total) * 100) / 100;
      if (amount <= 0) return json({ error: "Invalid payment amount" }, 400);
      order = data;
      const { error: orderSaveError } = await admin.from("orders").update({
        subtotal: quote.subtotal,
        discount_amount: quote.totalDiscount,
        total: quote.total,
        deposit_amount: isDeposit ? quote.payNow : 0,
        due_on_delivery: isDeposit ? quote.dueOnDelivery : 0,
      }).eq("id", data.id).is("paypal_order_id", null);
      if (orderSaveError) return json({ error: "Could not prepare this payment" }, 500);
    }

    const accessToken = await getAccessToken();
    const money = (value: number) => value.toFixed(2);
    let purchaseUnits: Array<Record<string, unknown>>;
    if (mode === "topup") {
      purchaseUnits = [{
        reference_id: orderId,
        amount: { currency_code: currency, value: money(amount) },
        description: "Lamra Lux wallet top-up",
      }];
    } else if (mode === "subscription") {
      purchaseUnits = [{
        reference_id: `subscription_${subscriptionId}`,
        amount: { currency_code: currency, value: money(amount) },
        description: "Lamra Lux subscription",
      }];
    } else {
      const vendorShare = Math.round(amount * 0.9 * 100) / 100;
      const platformShare = Math.round((amount - vendorShare) * 100) / 100;
      purchaseUnits = [{
        reference_id: `vendor_${orderId}`,
        amount: { currency_code: currency, value: money(vendorShare) },
        description: `Lamra Lux order ${orderId}`,
      }];
      if (platformShare > 0) {
        const platformUnit: Record<string, unknown> = {
          reference_id: `platform_${orderId}`,
          amount: { currency_code: currency, value: money(platformShare) },
          description: `Lamra Lux platform fee ${orderId}`,
        };
        const platformEmail = Deno.env.get("PAYPAL_PLATFORM_EMAIL");
        if (platformEmail) platformUnit.payee = { email_address: platformEmail };
        purchaseUnits.push(platformUnit);
      }
    }

    const response = await fetch(`${PAYPAL_BASE}/v2/checkout/orders`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        intent: "CAPTURE",
        purchase_units: purchaseUnits,
        application_context: { brand_name: "Lamra Lux", user_action: "PAY_NOW", shipping_preference: "NO_SHIPPING" },
      }),
    });
    const providerOrder = await response.json();
    if (!response.ok || typeof providerOrder.id !== "string") {
      console.error("PayPal order creation returned status", response.status);
      if (topupId) await admin.from("wallet_topups").update({ status: "failed" }).eq("id", topupId).eq("status", "pending");
      if (subscriptionId) await admin.from("subscription_payments").update({ status: "failed" }).eq("id", subscriptionId).eq("status", "pending");
      return json({ error: "Could not start PayPal payment" }, 502);
    }

    const linkResult = topupId
      ? await admin.from("wallet_topups").update({ paypal_order_id: providerOrder.id }).eq("id", topupId).eq("status", "pending").select("id").maybeSingle()
      : subscriptionId
      ? await admin.from("subscription_payments").update({ paypal_order_id: providerOrder.id }).eq("id", subscriptionId).eq("status", "pending").select("id").maybeSingle()
      : await admin.from("orders").update({ paypal_order_id: providerOrder.id }).eq("id", order?.id).is("paypal_order_id", null).select("id").maybeSingle();
    if (linkResult.error || !linkResult.data) return json({ error: "Could not link this payment" }, 409);

    return json({ providerOrderId: providerOrder.id, approveUrl: providerOrder.links?.find((link: any) => link.rel === "approve")?.href });
  } catch (error) {
    console.error("PayPal order request failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "PayPal is temporarily unavailable" }, 502);
  }
});
