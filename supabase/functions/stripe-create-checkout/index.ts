import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { safeCheckoutOrigin } from "../_shared/paymentSecurity.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    if (!supabaseUrl || !anonKey) return json({ error: "Checkout is temporarily unavailable." }, 503);

    const supabase = createClient(
      supabaseUrl,
      anonKey,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authError } = await supabase.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    let body: unknown;
    try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const tier = body && typeof body === "object" ? (body as Record<string, unknown>).tier : null;
    const prices: Record<string, number> = { buyer_pro: 9, seller_pro: 20 };
    if (typeof tier !== "string" || !Object.prototype.hasOwnProperty.call(prices, tier)) return json({ error: "Unsupported plan." }, 400);
    const amount = prices[tier];
    const productName = `Lamra Lux ${tier === "seller_pro" ? "Pro" : "Club"} (1 month)`;

    // Look up user's stored Stripe key
    const { data: keys } = await supabase
      .from("integration_keys")
      .select("api_key")
      .eq("user_id", user.id)
      .eq("provider", "stripe")
      .eq("is_active", true)
      .limit(1);

    const stripeKey = keys?.[0]?.api_key;
    if (!stripeKey) {
      return new Response(JSON.stringify({
        error: "no_stripe_key",
        message: "Add your Stripe Secret Key under Profile → APIs to enable card payments.",
      }), { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const origin = safeCheckoutOrigin(req.headers.get("origin"));
    const params = new URLSearchParams();
    params.append("mode", "payment");
    params.append("success_url", `${origin}/profile?upgrade=success&tier=${tier}`);
    params.append("cancel_url", `${origin}/profile?upgrade=cancel`);
    params.append("line_items[0][price_data][currency]", "usd");
    params.append("line_items[0][price_data][product_data][name]", productName);
    params.append("line_items[0][price_data][unit_amount]", String(Math.round(amount * 100)));
    params.append("line_items[0][quantity]", "1");
    params.append("metadata[user_id]", user.id);
    params.append("metadata[tier]", tier);

    const r = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: params.toString(),
    });
    const session = await r.json();
    if (!r.ok || typeof session?.url !== "string") {
      console.error("Stripe session creation returned status", r.status);
      return json({ error: "Stripe checkout is temporarily unavailable." }, 502);
    }

    return json({ url: session.url });
  } catch (e) {
    console.error("Stripe checkout request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "Stripe checkout is temporarily unavailable." }, 502);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
