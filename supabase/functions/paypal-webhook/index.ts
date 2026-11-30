import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.4";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, paypal-transmission-id, paypal-transmission-time, paypal-transmission-sig, paypal-cert-url, paypal-auth-algo",
};

const PAYPAL_BASE =
  Deno.env.get("PAYPAL_ENV") === "live"
    ? "https://api-m.paypal.com"
    : "https://api-m.sandbox.paypal.com";

async function token() {
  const clientId = Deno.env.get("PAYPAL_CLIENT_ID");
  const secret = Deno.env.get("PAYPAL_SECRET_KEY");
  if (!clientId || !secret) throw new Error("Payment provider unavailable");
  const r = await fetch(`${PAYPAL_BASE}/v1/oauth2/token`, {
    method: "POST",
    headers: { Authorization: `Basic ${btoa(`${clientId}:${secret}`)}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: "grant_type=client_credentials",
  });
  if (!r.ok) throw new Error("Payment provider unavailable");
  const result = await r.json();
  if (typeof result.access_token !== "string") throw new Error("Payment provider unavailable");
  return result.access_token;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405, headers: corsHeaders });

  try {
    const webhookId = Deno.env.get("PAYPAL_WEBHOOK_ID");
    if (!webhookId) {
      console.error("PayPal webhook is disabled because its verification ID is not configured");
      return new Response("Webhook verification is not configured", { status: 503, headers: corsHeaders });
    }
    const raw = await req.text();
    if (raw.length > 1_000_000) return new Response("Invalid request", { status: 413, headers: corsHeaders });
    const event = JSON.parse(raw);
    if (!event || typeof event !== "object" || typeof event.event_type !== "string") return new Response("Invalid request", { status: 400, headers: corsHeaders });
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceKey) return new Response("Webhook unavailable", { status: 503, headers: corsHeaders });
    const supabase = createClient(
      supabaseUrl,
      serviceKey,
      { auth: { persistSession: false, autoRefreshToken: false } },
    );

    const at = await token();
    const verify = await fetch(`${PAYPAL_BASE}/v1/notifications/verify-webhook-signature`, {
      method: "POST",
      headers: { Authorization: `Bearer ${at}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        auth_algo: req.headers.get("paypal-auth-algo"),
        cert_url: req.headers.get("paypal-cert-url"),
        transmission_id: req.headers.get("paypal-transmission-id"),
        transmission_sig: req.headers.get("paypal-transmission-sig"),
        transmission_time: req.headers.get("paypal-transmission-time"),
        webhook_id: webhookId,
        webhook_event: event,
      }),
    });
    const verification = verify.ok ? await verify.json() : null;
    if (verification?.verification_status !== "SUCCESS") {
      console.warn("PayPal webhook signature was rejected");
      return new Response("Invalid signature", { status: 400, headers: corsHeaders });
    }

    if (event.event_type === "PAYMENT.CAPTURE.COMPLETED") {
      const captureId = event.resource?.id;
      const orderRef = event.resource?.supplementary_data?.related_ids?.order_id;
      if (typeof captureId !== "string" || typeof orderRef !== "string" || !/^[A-Z0-9-]{8,100}$/i.test(orderRef)) {
        return new Response("Invalid payment event", { status: 400, headers: corsHeaders });
      }

      const accessToken = at;
      const providerResponse = await fetch(`${PAYPAL_BASE}/v2/checkout/orders/${encodeURIComponent(orderRef)}`, {
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      });
      if (!providerResponse.ok) return new Response("Could not verify payment", { status: 502, headers: corsHeaders });
      const providerOrder = await providerResponse.json();
      const captures = (providerOrder.purchase_units ?? []).flatMap((unit: any) => unit.payments?.captures ?? [])
        .filter((capture: any) => capture.status === "COMPLETED");
      const actualAmount = captures.reduce((sum: number, capture: any) => sum + Number(capture.amount?.value ?? 0), 0);
      const currencies = [...new Set(captures.map((capture: any) => capture.amount?.currency_code).filter((value: unknown) => typeof value === "string"))];
      if (!Number.isFinite(actualAmount) || currencies.length !== 1 || captures.length === 0) return new Response("Payment is not complete", { status: 202, headers: corsHeaders });
      const completeCaptureIds = captures.map((capture: any) => capture.id).filter((value: unknown) => typeof value === "string").join(",");

      const { data: subscription, error: subscriptionError } = await supabase.from("subscription_payments")
        .select("id, tier, amount, status")
        .eq("paypal_order_id", orderRef).maybeSingle();
      if (subscriptionError) return new Response("Could not verify payment", { status: 500, headers: corsHeaders });
      const { data: topup, error: topupError } = await supabase.from("wallet_topups")
        .select("id, amount, currency, status")
        .eq("paypal_order_id", orderRef).maybeSingle();
      if (topupError) return new Response("Could not verify payment", { status: 500, headers: corsHeaders });
      if (subscription) {
        if (subscription.status === "completed") return new Response("ok", { headers: corsHeaders });
        const fixedAmount = subscription.tier === "buyer_pro" ? 9 : subscription.tier === "seller_pro" ? 20 : 0;
        if (subscription.status !== "pending" || fixedAmount === 0 || Number(subscription.amount) !== fixedAmount ||
            Math.round(fixedAmount * 100) !== Math.round(actualAmount * 100) || String(currencies[0]).toUpperCase() !== "USD") {
          return new Response("Payment mismatch", { status: 409, headers: corsHeaders });
        }
        const { error: completeError } = await supabase.rpc("complete_subscription_payment", {
          _payment_id: subscription.id,
          _capture_id: completeCaptureIds || captureId,
          _actual_amount: actualAmount,
          _currency: String(currencies[0]),
        });
        if (completeError) return new Response("Could not finalize payment", { status: 500, headers: corsHeaders });
      } else if (topup) {
        if (topup.status === "completed") return new Response("ok", { headers: corsHeaders });
        if (topup.status !== "pending" || Math.round(Number(topup.amount) * 100) !== Math.round(actualAmount * 100) ||
            topup.currency.toUpperCase() !== String(currencies[0]).toUpperCase()) {
          return new Response("Payment mismatch", { status: 409, headers: corsHeaders });
        }
        const { error: completeError } = await supabase.rpc("complete_wallet_topup", {
          _topup_id: topup.id,
          _capture_id: completeCaptureIds || captureId,
          _actual_amount: actualAmount,
          _currency: String(currencies[0]),
        });
        if (completeError) return new Response("Could not finalize payment", { status: 500, headers: corsHeaders });
      } else {
        const { data: order, error: orderError } = await supabase.from("orders")
          .select("id, status, payment_method, total, deposit_amount")
          .eq("paypal_order_id", orderRef).maybeSingle();
        if (orderError) return new Response("Could not verify payment", { status: 500, headers: corsHeaders });
        if (!order) return new Response("ok", { headers: corsHeaders });
        const expected = Number(order.payment_method === "cod_advance" ? order.deposit_amount : order.total);
        if (order.status !== "pending" || Math.round(expected * 100) !== Math.round(actualAmount * 100) ||
            String(currencies[0]).toUpperCase() !== "USD") {
          return new Response("Payment mismatch", { status: 409, headers: corsHeaders });
        }
        const { error: updateError } = await supabase.from("orders")
          .update({ status: "processing", paypal_capture_id: completeCaptureIds || captureId })
          .eq("id", order.id).eq("status", "pending").is("paypal_capture_id", null);
        if (updateError) return new Response("Could not finalize payment", { status: 500, headers: corsHeaders });
      }
    }

    return new Response("ok", { headers: corsHeaders });
  } catch (error) {
    console.error("PayPal webhook processing failed", error instanceof Error ? error.name : "unknown");
    return new Response("error", { status: 500, headers: corsHeaders });
  }
});