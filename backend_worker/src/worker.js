import { renderAdminHtml, renderAdminManifest } from "./admin_ui.js";
import { ApiKeyPool } from "./key_pool.js";

const DEFAULT_MODEL = "gemini-3.5-flash-lite";

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      ...extraHeaders,
    },
  });
}

function parseCookies(cookieHeader = "") {
  const out = {};
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function randomToken(bytes = 24) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function createCoordinatorClass(BaseDO) {
  return class PathwayCoordinator extends BaseDO {
    constructor(ctx, env) {
      super(ctx, env);
      this.ctx = ctx;
      this.env = env;
    }

    async _getState() {
      const state = (await this.ctx.storage.get("state")) || {
        pathways: {},
        devices: {},
        pair_codes: {},
        auth_challenges: {},
        admin_sessions: {},
      };
      return state;
    }

    async _saveState(state) {
      await this.ctx.storage.put("state", state);
    }

    async fetch(request) {
      const url = new URL(request.url);
      const state = await this._getState();
      const now = Date.now();
      let body = {};
      if (request.method !== "GET" && request.method !== "HEAD") {
        try {
          body = await request.json();
        } catch {
          body = {};
        }
      }

      if (url.pathname === "/do/admin/session/create" && request.method === "POST") {
        const token = randomToken(24);
        state.admin_sessions[token] = { created_at: now, expires_at: now + 24 * 3600 * 1000 };
        await this._saveState(state);
        return json({ ok: true, token });
      }

      if (url.pathname === "/do/admin/session/check" && request.method === "POST") {
        const sess = state.admin_sessions[body.token];
        const valid = Boolean(sess && sess.expires_at > now);
        return json({ ok: valid });
      }

      if (url.pathname === "/do/admin/session/delete" && request.method === "POST") {
        delete state.admin_sessions[body.token];
        await this._saveState(state);
        return json({ ok: true });
      }

      if (url.pathname === "/do/pathways" && request.method === "GET") {
        const list = Object.values(state.pathways).map((p) => ({
          ...p,
          expired: Boolean(p.expires_at && p.expires_at <= now),
        }));
        return json({ ok: true, pathways: list });
      }

      if (url.pathname === "/do/pathways/create" && request.method === "POST") {
        const code = String(body.code || randomToken(4).toUpperCase()).trim();
        const label = String(body.label || code).trim();
        const durationSec = Number(body.duration_sec || 3600);
        const pathway = {
          code,
          label,
          status: "active",
          session_token: randomToken(16),
          duration_sec: durationSec,
          activated_at: now,
          expires_at: durationSec > 0 ? now + durationSec * 1000 : null,
          last_seen_at: now,
        };
        state.pathways[code] = pathway;
        await this._saveState(state);
        return json({ ok: true, pathway });
      }

      if (url.pathname === "/do/pathways/restrict" && request.method === "POST") {
        const p = state.pathways[body.code];
        if (!p) return json({ ok: false, error: "Pathway not found" }, 404);
        p.status = "restricted";
        await this._saveState(state);
        return json({ ok: true, pathway: p });
      }

      if (url.pathname === "/do/pathways/reopen" && request.method === "POST") {
        const p = state.pathways[body.code];
        if (!p) return json({ ok: false, error: "Pathway not found" }, 404);
        p.status = "active";
        await this._saveState(state);
        return json({ ok: true, pathway: p });
      }

      if (url.pathname === "/do/pathways/timer" && request.method === "POST") {
        const p = state.pathways[body.code];
        if (!p) return json({ ok: false, error: "Pathway not found" }, 404);
        const durationSec = Number(body.duration_sec || 3600);
        p.duration_sec = durationSec;
        p.expires_at = durationSec > 0 ? now + durationSec * 1000 : null;
        await this._saveState(state);
        return json({ ok: true, pathway: p });
      }

      if (url.pathname === "/do/pathways/delete" && request.method === "POST") {
        delete state.pathways[body.code];
        await this._saveState(state);
        return json({ ok: true });
      }

      if (url.pathname === "/do/session" && request.method === "POST") {
        const code = String(body.pathway_code || body.code || "").trim();
        if (!code) return json({ ok: false, error: "pathway_code is required" }, 400);
        let p = state.pathways[code];
        if (!p) {
          return json({ ok: false, error: "Invalid pathway_code" }, 403);
        }
        if (p.status !== "active") {
          return json({ ok: false, error: "Pathway is restricted" }, 403);
        }
        if (p.expires_at && p.expires_at <= now) {
          return json({ ok: false, error: "Pathway expired" }, 403);
        }
        if (body.session_key && p.session_token && body.session_key !== p.session_token) {
          return json({ ok: false, error: "Invalid session_key" }, 403);
        }
        p.last_seen_at = now;
        await this._saveState(state);
        return json({ ok: true, pathway: p, event: body.event || "heartbeat" });
      }

      if (url.pathname === "/do/devices" && request.method === "GET") {
        return json({ ok: true, devices: Object.values(state.devices) });
      }

      if (url.pathname === "/do/devices/pair" && request.method === "POST") {
        const code = randomToken(3).toUpperCase();
        state.pair_codes[code] = {
          code,
          label: String(body.label || "Admin Device"),
          expires_at: now + 10 * 60 * 1000,
          used: false,
        };
        await this._saveState(state);
        return json({ ok: true, pair_code: state.pair_codes[code] });
      }

      if (url.pathname === "/do/devices/register" && request.method === "POST") {
        const pair = state.pair_codes[body.pair_code];
        if (!pair || pair.used || pair.expires_at <= now) {
          return json({ ok: false, error: "Invalid or expired pair_code" }, 400);
        }
        pair.used = true;
        const deviceId = body.device_id || randomToken(8);
        state.devices[deviceId] = {
          device_id: deviceId,
          name: body.name || pair.label,
          platform: body.platform || "android",
          pubkey_spki: body.pubkey_spki || "",
          fingerprint: body.fingerprint || "",
          status: "active",
          created_at: now,
          last_seen_at: now,
        };
        await this._saveState(state);
        return json({ ok: true, device: state.devices[deviceId] });
      }

      if (url.pathname === "/do/devices/revoke" && request.method === "POST") {
        const d = state.devices[body.device_id];
        if (!d) return json({ ok: false, error: "Device not found" }, 404);
        d.status = "revoked";
        await this._saveState(state);
        return json({ ok: true, device: d });
      }

      if (url.pathname === "/do/devices/activate" && request.method === "POST") {
        const d = state.devices[body.device_id];
        if (!d) return json({ ok: false, error: "Device not found" }, 404);
        d.status = "active";
        await this._saveState(state);
        return json({ ok: true, device: d });
      }

      if (url.pathname === "/do/devices/delete" && request.method === "POST") {
        delete state.devices[body.device_id];
        await this._saveState(state);
        return json({ ok: true });
      }

      return json({ ok: false, error: "Unknown coordinator route" }, 404);
    }
  };
}

function getCoordinatorStub(env) {
  if (!env?.COORDINATOR) {
    throw new Error("COORDINATOR Durable Object binding is not configured.");
  }
  const id = env.COORDINATOR.idFromName("global");
  return env.COORDINATOR.get(id);
}

async function callDO(env, path, method = "GET", payload = null) {
  const stub = getCoordinatorStub(env);
  const init = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (payload !== null && method !== "GET") {
    init.body = JSON.stringify(payload);
  }
  return stub.fetch(new Request(`https://coordinator.internal${path}`, init));
}

async function isAdminAuthenticated(request, env) {
  const cookies = parseCookies(request.headers.get("Cookie") || "");
  const token = cookies.admin_session || request.headers.get("X-Admin-Token") || "";
  if (!token) return false;
  const res = await callDO(env, "/do/admin/session/check", "POST", { token });
  const data = await res.json();
  return Boolean(data.ok);
}

async function callGeminiSolve(env, { textPrompt, imageBase64, mimeType }) {
  const pool = ApiKeyPool.fromEnv(env);
  const model = env?.PRIMARY_MODEL || DEFAULT_MODEL;
  const systemInstruction =
    "You are a visual screen analysis engine. Return ONLY valid JSON with keys: " +
    "transcribed (string), subject (string), reason (string), answer_label (string), " +
    "answer_text (string), confidence (number 0..1), x_1000 (integer 0..1000 or -1), y_1000 (integer 0..1000 or -1). " +
    "When an image is provided, x_1000 is the normalized horizontal position (0=left edge, 1000=right edge) " +
    "and y_1000 is the normalized vertical position (0=top edge, 1000=bottom edge) pointing directly to the " +
    "center of the correct answer choice, button, or target area on screen.";

  const parts = [];
  if (imageBase64) {
    parts.push({
      inline_data: {
        mime_type: mimeType || "image/png",
        data: imageBase64,
      },
    });
  }
  parts.push({
    text: textPrompt || "Analyze the provided input and return the JSON result.",
  });

  const payload = {
    system_instruction: { parts: [{ text: systemInstruction }] },
    contents: [{ role: "user", parts }],
    generationConfig: {
      responseMimeType: "application/json",
    },
  };

  return pool.withFailover(async (apiKey) => {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model,
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      const err = new Error(`Gemini API HTTP ${resp.status}: ${errText.slice(0, 300)}`);
      err.status = resp.status;
      throw err;
    }

    const result = await resp.json();
    const rawText = result?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    let parsed;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = {
        transcribed: "",
        subject: "raw",
        reason: rawText,
        answer_label: "",
        answer_text: rawText,
        confidence: 0.5,
        x_1000: -1,
        y_1000: -1,
      };
    }
    return { model, result: parsed };
  });
}

export async function handleRequest(request, env) {
  const url = new URL(request.url);

  if (url.pathname === "/" && request.method === "GET") {
    const pool = ApiKeyPool.fromEnv(env);
    return new Response(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><title>Platform Backend</title>` +
        `<style>body{font-family:system-ui,sans-serif;background:#0b1120;color:#e2e8f0;padding:32px;max-width:680px;margin:0 auto}a{color:#60a5fa}code{background:#1e293b;padding:2px 6px;border-radius:4px}</style>` +
        `</head><body><h1>Platform Backend Active</h1>` +
        `<p>Model: <code>${env?.PRIMARY_MODEL || DEFAULT_MODEL}</code> | Keys: <code>${pool.size}</code></p>` +
        `<ul><li><a href="/admin">Admin Panel (/admin)</a></li><li><a href="/health">Health JSON (/health)</a></li><li><a href="/bundle.zip">Client Bundle (/bundle.zip)</a></li></ul>` +
        `</body></html>`,
      { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  if (url.pathname === "/health" && request.method === "GET") {
    const pool = ApiKeyPool.fromEnv(env);
    return json({
      ok: true,
      service: "platform-backend",
      model: env?.PRIMARY_MODEL || DEFAULT_MODEL,
      keys_configured: pool.size,
      timestamp: new Date().toISOString(),
    });
  }

  if ((url.pathname === "/bundle.zip" || url.pathname === "/runtime.zip") && (request.method === "GET" || request.method === "HEAD")) {
    if (!env?.BUNDLE_KV) {
      return json({ ok: false, error: "BUNDLE_KV is not configured" }, 404);
    }
    const key = url.pathname.slice(1);
    const bytes = await env.BUNDLE_KV.get(key, { type: "arrayBuffer" });
    if (!bytes) {
      return json({ ok: false, error: `${key} not uploaded` }, 404);
    }
    return new Response(request.method === "HEAD" ? null : bytes, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Length": String(bytes.byteLength),
        "Content-Disposition": `attachment; filename="${key}"`,
      },
    });
  }

  if (url.pathname === "/.well-known/assetlinks.json" && request.method === "GET") {
    const pkg = env?.ANDROID_APP_PACKAGE || "com.example.admin";
    const sha = env?.ANDROID_CERT_SHA256 || "";
    return json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: pkg,
          sha256_cert_fingerprints: sha ? [sha] : [],
        },
      },
    ]);
  }

  if (url.pathname === "/admin" && request.method === "GET") {
    return new Response(renderAdminHtml({ shortHost: env?.SHORT_HOST || url.host }), {
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
    });
  }

  if (url.pathname === "/admin/manifest.webmanifest" && request.method === "GET") {
    return new Response(renderAdminManifest(), {
      status: 200,
      headers: { "Content-Type": "application/manifest+json; charset=utf-8" },
    });
  }

  if (url.pathname === "/api/admin/login" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const expected = env?.ADMIN_PASSWORD || "admin123";
    if (!body.password || body.password !== expected) {
      return json({ ok: false, error: "Invalid password" }, 401);
    }
    const doRes = await callDO(env, "/do/admin/session/create", "POST", {});
    const data = await doRes.json();
    return json(
      { ok: true },
      200,
      {
        "Set-Cookie": `admin_session=${encodeURIComponent(
          data.token,
        )}; Path=/; HttpOnly; SameSite=Lax`,
      },
    );
  }

  if (url.pathname === "/api/admin/logout" && request.method === "POST") {
    const cookies = parseCookies(request.headers.get("Cookie") || "");
    if (cookies.admin_session) {
      await callDO(env, "/do/admin/session/delete", "POST", { token: cookies.admin_session });
    }
    return json(
      { ok: true },
      200,
      { "Set-Cookie": "admin_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax" },
    );
  }

  if (url.pathname.startsWith("/api/admin/")) {
    const authed = await isAdminAuthenticated(request, env);
    if (!authed) {
      return json({ ok: false, error: "Unauthorized" }, 401);
    }
    const body = request.method === "GET" ? null : await request.json().catch(() => ({}));

    if (url.pathname === "/api/admin/pathways" && request.method === "GET") {
      return callDO(env, "/do/pathways", "GET");
    }
    if (url.pathname === "/api/admin/pathways" && request.method === "POST") {
      return callDO(env, "/do/pathways/create", "POST", body);
    }
    if (url.pathname === "/api/admin/pathways/restrict" && request.method === "POST") {
      return callDO(env, "/do/pathways/restrict", "POST", body);
    }
    if (url.pathname === "/api/admin/pathways/reopen" && request.method === "POST") {
      return callDO(env, "/do/pathways/reopen", "POST", body);
    }
    if (url.pathname === "/api/admin/pathways/timer" && request.method === "POST") {
      return callDO(env, "/do/pathways/timer", "POST", body);
    }
    if (url.pathname === "/api/admin/pathways/delete" && request.method === "POST") {
      return callDO(env, "/do/pathways/delete", "POST", body);
    }
    if (url.pathname === "/api/admin/devices" && request.method === "GET") {
      return callDO(env, "/do/devices", "GET");
    }
    if (url.pathname === "/api/admin/devices/pair" && request.method === "POST") {
      return callDO(env, "/do/devices/pair", "POST", body);
    }
    if (url.pathname === "/api/admin/devices/register" && request.method === "POST") {
      return callDO(env, "/do/devices/register", "POST", body);
    }
    if (url.pathname === "/api/admin/devices/revoke" && request.method === "POST") {
      return callDO(env, "/do/devices/revoke", "POST", body);
    }
    if (url.pathname === "/api/admin/devices/activate" && request.method === "POST") {
      return callDO(env, "/do/devices/activate", "POST", body);
    }
    if (url.pathname === "/api/admin/devices/delete" && request.method === "POST") {
      return callDO(env, "/do/devices/delete", "POST", body);
    }
  }

  if (url.pathname === "/session" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    return callDO(env, "/do/session", "POST", body);
  }

  if (url.pathname === "/solve" && request.method === "POST") {
    const accessToken = env?.ACCESS_TOKEN;
    if (accessToken) {
      const authHeader = request.headers.get("Authorization") || "";
      const bearer = authHeader.startsWith("Bearer ") ? authHeader.slice(7).trim() : "";
      if (bearer !== accessToken) {
        return json({ ok: false, error: "Invalid ACCESS_TOKEN" }, 401);
      }
    }

    const contentType = request.headers.get("Content-Type") || "";
    let textPrompt = "";
    let imageBase64 = "";
    let mimeType = "image/png";

    if (contentType.includes("application/json")) {
      const body = await request.json().catch(() => ({}));
      textPrompt = body.prompt || body.text || "";
      imageBase64 = body.image_base64 || "";
      mimeType = body.mime_type || "image/png";
    } else if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      textPrompt = String(form.get("prompt") || "");
      const file = form.get("image") || form.get("file");
      if (file && typeof file.arrayBuffer === "function") {
        imageBase64 = arrayBufferToBase64(await file.arrayBuffer());
        mimeType = file.type || "image/png";
      }
    } else if (contentType.startsWith("image/")) {
      imageBase64 = arrayBufferToBase64(await request.arrayBuffer());
      mimeType = contentType.split(";")[0].trim();
    } else {
      textPrompt = await request.text();
    }

    if (!textPrompt && !imageBase64) {
      return json({ ok: false, error: "Provide prompt/text or image" }, 400);
    }

    try {
      const solved = await callGeminiSolve(env, { textPrompt, imageBase64, mimeType });
      return json({ ok: true, ...solved });
    } catch (err) {
      return json({ ok: false, error: err.message }, err.status || 502);
    }
  }

  return new Response("Not found", { status: 404 });
}

export default {
  async fetch(request, env) {
    return handleRequest(request, env);
  },
};
