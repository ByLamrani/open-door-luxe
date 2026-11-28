import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3";
import { serializeTrackedOrder } from "../_shared/orderTracking.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const RequestBody = z.object({
  order_id: z.string().trim().min(1).max(100).regex(/^[A-Za-z0-9_-]+$/),
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }
  const parsed = RequestBody.safeParse(rawBody);
  if (!parsed.success) return json({ error: "Invalid order ID" }, 400);

  const url = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !serviceKey) return json({ error: "Tracking is temporarily unavailable" }, 500);

  try {
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const authorization = req.headers.get("Authorization");
    let viewerId: string | null = null;
    if (authorization?.startsWith("Bearer ")) {
      const token = authorization.slice("Bearer ".length);
      const { data, error } = await admin.auth.getUser(token);
      if (!error) viewerId = data.user?.id ?? null;
    }

    const { data: order, error } = await admin
      .from("orders")
      .select("user_id, order_id, status, created_at, items, total, shipping_info")
      .eq("order_id", parsed.data.order_id.toUpperCase())
      .maybeSingle();
    if (error) return json({ error: "Could not look up this order" }, 500);
    if (!order) return json({ order: null });

    return json({ order: serializeTrackedOrder(order, viewerId) });
  } catch (error) {
    console.error("Order tracking lookup failed", error);
    return json({ error: "Could not look up this order" }, 500);
  }
});