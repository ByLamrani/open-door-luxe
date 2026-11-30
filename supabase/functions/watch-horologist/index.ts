import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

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
    if (!url || !serviceKey || !token) return json({ error: "Sign in to use watch advice." }, 401);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sign in to use watch advice." }, 401);
    let body: unknown;
    try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const { wristSize, productName, productDescription, action } = input;
    if (action !== "fit-check" && action !== "ask") return json({ error: "Invalid action" }, 400);
    if (action === "ask") {
      if (typeof input.question !== "string" || !input.question.trim() || input.question.length > 2000) return json({ error: "Enter a short question." }, 400);
    } else if (typeof wristSize !== "number" || !Number.isFinite(wristSize) || wristSize < 5 || wristSize > 40 ||
      typeof productName !== "string" || !productName.trim() || productName.length > 160 ||
      (productDescription !== undefined && (typeof productDescription !== "string" || productDescription.length > 2000))) {
      return json({ error: "Invalid watch details." }, 400);
    }
    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) return json({ error: "Watch advice is temporarily unavailable." }, 503);

    if (action === "fit-check") {
      const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-3-flash-preview",
          messages: [
            {
              role: "system",
              content: `You are an expert horologist (watch specialist) for "Lamra Lux" luxury watch store. You help customers with watch sizing and fit advice.

Given a wrist circumference in cm, provide:
1. Whether the watch will fit well
2. How many links might need to be removed (standard link = ~1cm, most watches come with 20-22cm band)
3. Which strap hole they'd likely use (for leather straps, holes are ~1cm apart, starting at ~16cm)
4. Comfort tips
5. Any maintenance advice

Standard watch sizes:
- Small: 36-38mm case, fits 14-16cm wrists
- Medium: 39-42mm case, fits 16-19cm wrists  
- Large: 43-46mm case, fits 19-22cm wrists

Be concise, professional, and luxury-oriented in tone.`
            },
            {
              role: "user",
              content: `My wrist circumference is ${wristSize}cm. I'm looking at the "${productName}". ${productDescription ? `Product details: ${productDescription}` : ''} Can you do a fit-check and give me sizing advice?`
            }
          ],
        }),
      });

      if (!response.ok) {
        const t = await response.text();
        console.error("AI error:", response.status, t);
        return new Response(JSON.stringify({ error: "AI horologist failed" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const data = await response.json();
      const advice = data.choices?.[0]?.message?.content || "Unable to provide advice at this time.";

      return new Response(JSON.stringify({ advice }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "ask") {
      const question = input.question as string;
      const response = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${LOVABLE_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "google/gemini-3-flash-preview",
          messages: [
            {
              role: "system",
              content: `You are an expert horologist for "Lamra Lux". Answer questions about watch care, maintenance, sizing, and technical details. Be concise and professional.`
            },
            { role: "user", content: question }
          ],
        }),
      });

      if (!response.ok) {
        return new Response(JSON.stringify({ error: "AI failed" }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const data = await response.json();
      return new Response(JSON.stringify({ answer: data.choices?.[0]?.message?.content }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ error: "Invalid action" }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    console.error("Watch advice request failed", e instanceof Error ? e.name : "unknown");
    return json({ error: "Watch advice is temporarily unavailable." }, 502);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
