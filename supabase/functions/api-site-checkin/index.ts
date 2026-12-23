import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: corsHeaders });
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost") ||
      host.endsWith(".local") || host.endsWith(".internal") ||
      host.endsWith(".test") || host.endsWith(".invalid") ||
      host === "metadata.google.internal") return true;

  const parts = host.split(".");
  if (parts.length === 4 && parts.every(p => /^\d+$/.test(p))) {
    const n = parts.map(Number);
    const [a, b] = n;
    return a === 0 || a === 10 || a === 127 || a >= 224 ||
      (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) ||
      (a === 198 && (b === 18 || b === 19)) || (a === 192 && b === 0);
  }
  if (host.includes(":")) {
    if (host === "::" || host === "::1" || host.startsWith("fc") ||
        host.startsWith("fd") || /^fe[89ab]/.test(host) ||
        host.startsWith("::ffff:")) return true;
  }
  return false;
}

function safeExcerpt(value: string): string {
  return value.slice(0, 1400)
    .replace(/(token|cookie|authorization|api[_-]?key|secret)\s*[:=]\s*[^,\s;]+/gi, "$1=[redacted]");
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "需要管理员登录" }, 401);

    const url = Deno.env.get("SUPABASE_URL") || "";
    const secretMap = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const serviceKey = secretMap.default || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!url || !serviceKey) return json({ error: "签到服务尚未完成服务端配置" }, 500);

    const publicKey = Deno.env.get("SUPABASE_ANON_KEY") || Deno.env.get("SUPABASE_PUBLISHABLE_KEY") || "";
    if (!publicKey) return json({ error: "签到服务缺少公开 API Key 配置" }, 500);

    const authDb = createClient(url, publicKey, {
      global: { headers: { Authorization: "Bearer " + token } },
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data: userData, error: authError } = await authDb.auth.getUser();
    const user = userData?.user;
    if (authError || !user) return json({ error: "登录状态无效，请重新登录" }, 401);

    // Check admin membership with the user's own JWT so the existing
    // "Admins can read own record" RLS policy is applied as intended.
    const { data: adminRow, error: adminError } = await authDb
      .from("site_admins").select("user_id").eq("user_id", user.id).maybeSingle();
    if (adminError || !adminRow) return json({ error: "仅管理员可以执行站子签到" }, 403);

    const adminDb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

    const body = await req.json().catch(() => ({}));
    const requestedIds = Array.isArray(body?.site_ids) ? body.site_ids.map(String).slice(0, 50) : null;
    let query = adminDb.from("api_site_checkin_configs")
      .select("site_id,enabled,request_url,http_method,request_headers,request_body,success_contains");
    query = requestedIds ? query.in("site_id", requestedIds) : query.eq("enabled", true);
    const { data: configs, error: configError } = await query;
    if (configError) return json({ error: "读取签到配置失败：" + configError.message }, 500);

    const siteIds = [...new Set((configs || []).map(x => x.site_id))];
    const { data: sites } = siteIds.length
      ? await adminDb.from("api_sites").select("id,name").in("id", siteIds)
      : { data: [] as { id: string; name: string }[] };
    const siteNames = new Map((sites || []).map(x => [x.id, x.name]));
    const results: Record<string, unknown>[] = [];

    for (const cfg of configs || []) {
      const siteName = siteNames.get(cfg.site_id) || "未命名站点";
      const started = Date.now();
      let status = "failed";
      let httpStatus: number | null = null;
      let excerpt = "";
      let message = "";

      if (!cfg.enabled) {
        status = "skipped";
        message = "该站子的签到配置未启用";
      } else {
        try {
          const target = new URL(cfg.request_url);
          if (target.protocol !== "https:" || target.username || target.password || isPrivateHost(target.hostname)) {
            throw new Error("签到 URL 必须是公开 HTTPS 地址，不能指向本机或内网地址");
          }
          const method = cfg.http_method === "POST" ? "POST" : "GET";
          const headers = new Headers();
          const sourceHeaders = cfg.request_headers && typeof cfg.request_headers === "object" ? cfg.request_headers : {};
          for (const [key, value] of Object.entries(sourceHeaders)) {
            const lower = key.toLowerCase();
            if (["host", "content-length", "connection", "transfer-encoding", "upgrade"].includes(lower)) continue;
            if (typeof value !== "string" && typeof value !== "number") continue;
            headers.set(key, String(value));
          }
          if (method === "POST" && cfg.request_body && !headers.has("content-type")) {
            headers.set("Content-Type", "application/json");
          }
          const response = await fetch(target.toString(), {
            method,
            headers,
            body: method === "POST" ? (cfg.request_body || "") : undefined,
            redirect: "manual",
            signal: AbortSignal.timeout(18000),
          });
          httpStatus = response.status;
          const raw = await response.text();
          excerpt = safeExcerpt(raw);
          if (response.status >= 300 && response.status < 400) {
            status = "failed";
            message = "站点返回重定向；为避免凭证被转发到其他地址，本次未跟随跳转。";
          } else if (response.ok && cfg.success_contains) {
            status = raw.includes(cfg.success_contains) ? "success" : "failed";
            message = status === "success" ? "响应包含设定的成功关键词。" : "HTTP 请求成功，但响应中未找到成功关键词；请检查接口规则。";
          } else if (response.ok) {
            status = "unverified";
            message = "HTTP 请求已成功发出，但没有配置成功判定关键词，不能确认站点已记账。";
          } else {
            status = "failed";
            message = "站点返回 HTTP " + response.status;
          }
        } catch (error) {
          status = "failed";
          message = error instanceof Error ? error.message : "签到请求失败";
        }
      }

      const duration = Date.now() - started;
      await adminDb.from("api_site_checkin_runs").insert({
        site_id: cfg.site_id,
        status,
        http_status: httpStatus,
        response_excerpt: excerpt || message,
        duration_ms: duration,
        created_by: user.id,
      });
      results.push({
        site_id: cfg.site_id,
        site_name: siteName,
        status,
        http_status: httpStatus,
        duration_ms: duration,
        message,
        response_excerpt: excerpt,
      });
    }

    return json({ results, count: results.length });
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "签到服务内部错误" }, 500);
  }
});
