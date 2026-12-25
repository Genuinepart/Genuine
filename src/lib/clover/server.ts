import "server-only";
import { createClient } from "@supabase/supabase-js";
import { env } from "@/lib/env";

export function clover() {
  const { CLOVER_MODE: mode, CLOVER_API_TOKEN: token, CLOVER_MERCHANT_ID: merchant,
    CLOVER_WEBHOOK_SECRET: secret, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  if (!key || !env.supabaseUrl || !secret || !merchant || !token ||
      !env.siteUrl.startsWith("https://") || !["sandbox","live"].includes(mode ?? "") ||
      (mode === "live" && process.env.VERCEL_ENV !== "production") ||
      (mode === "sandbox" && process.env.VERCEL_ENV === "production")) return null;
  const base = mode === "live" ? "https://api.clover.com" : "https://apisandbox.dev.clover.com";
  return {base,token,merchant,secret,origin:new URL(env.siteUrl).origin};
}

// Only call from server actions or verified payment callbacks.
export function checkoutDb() {
  return createClient(env.supabaseUrl,process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {auth:{persistSession:false, autoRefreshToken:false}});
}

export function policies() {
  try {
    return JSON.parse(process.env.CLOVER_TAX_RULES ?? "{}") ?? {};
  } catch { return {}; }
}
