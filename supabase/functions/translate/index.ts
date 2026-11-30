// Batch translation endpoint used to localise dynamic content (product names,
// descriptions, category blurbs) into the active site language.
import { createClient } from "npm:@supabase/supabase-js@2";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const LANG_NAMES: Record<string, string> = {
  en: "English",
  fr: "French",
  ar: "Arabic",
  es: "Spanish",
  ru: "Russian",
  de: "German",
  zh: "Simplified Chinese",
  ja: "Japanese",
  ko: "Korean",
  nl: "Dutch",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const token = req.headers.get("Authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
    if (!url || !serviceKey || !token) return json({ error: "Sign in to translate content." }, 401);
    const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data: authData, error: authError } = await admin.auth.getUser(token);
    if (authError || !authData.user) return json({ error: "Sign in to translate content." }, 401);

    let body: unknown;
    try { body = await req.json(); } catch { return json({ error: "Invalid request." }, 400); }
    const input = body && typeof body === "object" ? body as Record<string, unknown> : {};
    const target = input.target;
    if (typeof target !== "string" || !Object.prototype.hasOwnProperty.call(LANG_NAMES, target)) return json({ error: "Unsupported language." }, 400);
    if (!Array.isArray(input.texts) || input.texts.length > 25) return json({ error: "Invalid translation batch." }, 400);
    const list: string[] = [];
    let totalLength = 0;
    for (const text of input.texts) {
      if (typeof text !== "string" || text.length > 1500) return json({ error: "A translation item is too long." }, 400);
      totalLength += text.length;
      if (totalLength > 12000) return json({ error: "Translation batch is too large." }, 413);
      list.push(text);
    }
    const langName = LANG_NAMES[target];

    if (list.length === 0 || target === "en") {
      return json({ translations: list });
    }

    const apiKey = Deno.env.get("LOVABLE_API_KEY");
    if (!apiKey) return json({ translations: list });

    const res = await fetch("https://ai.gateway.lovable.dev/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "google/gemini-3-flash-preview",
        messages: [
          {
            role: "system",
            content:
              `You are a translation engine for a Moroccan luxury boutique. Translate each string into ${langName}. ` +
              `Keep the brand name "Lamra Lux" untouched. Preserve tone and length. ` +
              `Reply with ONLY a JSON array of translated strings, same order and same length as the input array.`,
          },
          { role: "user", content: JSON.stringify(list) },
        ],
      }),
    });

    if (res.status === 429 || res.status === 402) {
      return json({ translations: list });
    }

    const data = await res.json();
    const raw: string = data?.choices?.[0]?.message?.content ?? "[]";
    const cleaned = raw.replace(/```json|```/g, "").trim();
    let translations: string[] = list;
    try {
      const parsed = JSON.parse(cleaned);
      if (Array.isArray(parsed) && parsed.length === list.length) translations = parsed.map(String);
    } catch {
      // keep originals
    }

    return json({ translations });
  } catch (error) {
    console.error("Translation request failed", error instanceof Error ? error.name : "unknown");
    return json({ translations: [], error: "Translation is temporarily unavailable." }, 500);
  }
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
