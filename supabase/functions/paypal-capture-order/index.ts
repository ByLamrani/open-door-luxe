import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
};

const PAYPAL_BASE = Deno.env.get("PAYPAL_ENV") === "live" ? "https://api-m.paypal.com" : "https://api-m.sandbox.paypal.com";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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
    const providerOrderId = body && typeof body === "object" ? (body as Record<string, unknown>).providerOrderId : null;
    if (typeof providerOrderId !== "string" || !/^[A-Z0-9-]{8,64}$/i.test(providerOrderId)) return json({ error: "Invalid payment reference" }, 400);

    const { data: subscription, error: subscriptionError } = await admin.from("subscription_payments")
      .select("id, user_id, tier, amount, status, paypal_capture_id")
      .eq("paypal_order_id", providerOrderId).maybeSingle();
    if (subscriptionError) return json({ error: "Could not verify this payment" }, 500);
    const { data: topup, error: topupError } = await admin.from("wallet_topups")
      .select("id, user_id, amount, currency, status, paypal_capture_id")
      .eq("paypal_order_id", providerOrderId).maybeSingle();
    if (topupError) return json({ error: "Could not verify this payment" }, 500);
    let order: Record<string, any> | null = null;
    if (subscription) {
      if (subscription.user_id !== authData.user.id) return json({ error: "Payment not found" }, 404);
      if (subscription.status === "completed") return json({ captureId: subscription.paypal_capture_id, status: "COMPLETED", amount: Number(subscription.amount), currency: "USD" });
      if (subscription.status !== "pending") return json({ error: "Payment is not pending" }, 409);
    } else if (topup) {
      if (topup.user_id !== authData.user.id) return json({ error: "Payment not found" }, 404);
      if (topup.status === "completed") return json({ captureId: topup.paypal_capture_id, status: "COMPLETED", amount: Number(topup.amount), currency: topup.currency });
      if (topup.status !== "pending") return json({ error: "Payment is not pending" }, 409);
    } else {
      const { data, error } = await admin.from("orders")
        .select("id, user_id, order_id, status, payment_method, total, deposit_amount, paypal_capture_id")
        .eq("paypal_order_id", providerOrderId)
        .maybeSingle();
      if (error || !data || data.user_id !== authData.user.id) return json({ error: "Payment not found" }, 404);
      order = data;
      if (order.paypal_capture_id) return json({ captureId: order.paypal_capture_id, status: "COMPLETED", amount: Number(order.payment_method === "cod_advance" ? order.deposit_amount : order.total), currency: "USD" });
      if (order.status !== "pending") return json({ error: "Order is not payable" }, 409);
    }

    const accessToken = await getAccessToken();
    const response = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${encodeURIComponent(providerOrderId)}/capture`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    });
    const data = await response.json();
    if (!response.ok) {
      console.error("PayPal capture returned status", response.status);
      return json({ error: "Payment could not be completed" }, 502);
    }
    if (data.status !== "COMPLETED") return json({ captureId: null, status: "PENDING", amount: 0, currency: "USD" }, 202);

    const captures = (data.purchase_units ?? []).flatMap((unit: any) => unit.payments?.captures ?? []);
    const totalAmount = captures.reduce((sum: number, capture: any) => sum + Number(capture.amount?.value ?? 0), 0);
    const currencies = [...new Set(captures.map((capture: any) => capture.amount?.currency_code).filter((value: unknown) => typeof value === "string"))];
    const captureId = captures.map((capture: any) => capture.id).filter((value: unknown) => typeof value === "string").join(",");
    const currency = currencies[0] ?? "";
    const expectedAmount = subscription
      ? Number(subscription.amount)
      : topup
      ? Number(topup.amount)
      : Number(order?.payment_method === "cod_advance" ? order.deposit_amount : order?.total);
    const expectedCurrency = topup?.currency ?? "USD";
    if (!Number.isFinite(totalAmount) || Math.round(totalAmount * 100) !== Math.round(expectedAmount * 100) ||
        currencies.length !== 1 || currency.toUpperCase() !== expectedCurrency.toUpperCase() || !captureId) {
      console.error("PayPal capture amount did not match the recorded payment");
      return json({ error: "Payment amount could not be verified" }, 409);
    }

    if (subscription) {
      const { data: completed, error: completeError } = await admin.rpc("complete_subscription_payment", {
        _payment_id: subscription.id,
        _capture_id: captureId,
        _actual_amount: totalAmount,
        _currency: currency,
      });
      if (completeError || completed?.success !== true) return json({ error: "Payment could not be finalized" }, 500);
    } else if (topup) {
      const { data: completed, error: completeError } = await admin.rpc("complete_wallet_topup", {
        _topup_id: topup.id,
        _capture_id: captureId,
        _actual_amount: totalAmount,
        _currency: currency,
      });
      if (completeError || completed?.success !== true) return json({ error: "Payment could not be finalized" }, 500);
    } else if (order) {
      const { data: updated, error: updateError } = await admin.from("orders")
        .update({ status: "processing", paypal_capture_id: captureId })
        .eq("id", order.id).eq("status", "pending").is("paypal_capture_id", null)
        .select("id").maybeSingle();
      if (updateError || !updated) return json({ error: "Payment could not be finalized" }, 409);
    }

    return json({ captureId, status: "COMPLETED", amount: totalAmount, currency });
  } catch (error) {
    console.error("PayPal capture request failed", error instanceof Error ? error.name : "unknown");
    return json({ error: "Payment could not be completed" }, 502);
  }
});
