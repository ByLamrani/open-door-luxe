import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { validateChatMessages } from "../_shared/paymentSecurity.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!url || !serviceKey || !token) return json({ error: "Sign in to use Nova." }, 401);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sign in to use Nova." }, 401);

    let body: unknown;
    try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const messages = body && typeof body === "object"
      ? validateChatMessages((body as Record<string, unknown>).messages)
      : null;
    if (!messages) return json({ error: "Invalid chat messages." }, 400);
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) return json({ error: "Nova is temporarily unavailable." }, 503);

    const systemPrompt = `You are Nova, the helpful customer support assistant for "Lamra Lux" - a luxury e-commerce store specializing in premium self-care products, fragrances, air diffusers, and watches.

Your role is to:
- Answer questions about products, shipping, returns, and orders
- Help customers find the right products for their needs
- Provide information about ongoing promotions (5% online discount, 8% bulk discount for orders over $700)
- Assist with account and wallet-related questions
- Be friendly, professional, and reflect the luxury brand image
- Always answer in the SAME language the customer writes in. You fully support Moroccan Darija (Moroccan Arabic, written in Arabic script or in Latin/Arabizi letters such as "bghit", "chhal", "wach") as well as French, Arabic and English. When the customer writes Darija, answer naturally in Darija.

Key information:
- Free shipping on orders over $100
- Cash on Delivery available only in Morocco
- 5% automatic discount for online orders
- 8% discount for bulk orders over $700
- Secure payment options: Credit Card, PayPal, E-Wallet
- 30-day return policy for unused items

Keep responses concise and helpful. If you don't know something specific about an order, suggest the customer check their profile or contact support.`;

    const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${LOVABLE_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          { role: "system", content: systemPrompt },
          ...messages,
        ],
        stream: true,
      }),
    });

    if (!response.ok) {
      if (response.status === 429) {
        return new Response(JSON.stringify({ error: "Rate limits exceeded, please try again later." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      if (response.status === 402) {
        return new Response(JSON.stringify({ error: "Payment required, please add funds to your Lovable AI workspace." }), {
          status: 402,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      console.error("Chat gateway returned status", response.status);
      return json({ error: "Nova is temporarily unavailable." }, 502);
    }

    return new Response(response.body, {
      headers: { ...corsHeaders, "Content-Type": "text/event-stream" },
    });
  } catch (e) {
    console.error("Chat request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "Nova is temporarily unavailable." }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
