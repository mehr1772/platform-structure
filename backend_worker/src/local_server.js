import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker, { createCoordinatorClass } from "./worker.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "../..");
const envPath = path.join(rootDir, ".env");
const statePath = path.join(__dirname, "../.local_state.json");

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq === -1) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    if (!(k in process.env)) {
      process.env[k] = v;
    }
  }
}

loadEnv(envPath);

class LocalBaseDO {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
  }
}

const PathwayCoordinator = createCoordinatorClass(LocalBaseDO);

const store = new Map();
if (fs.existsSync(statePath)) {
  try {
    const saved = JSON.parse(fs.readFileSync(statePath, "utf8"));
    for (const [k, v] of Object.entries(saved)) {
      store.set(k, v);
    }
  } catch {
    // ignore corrupt local state
  }
}

const storage = {
  async get(key) {
    return store.get(key);
  },
  async put(key, value) {
    store.set(key, value);
    fs.writeFileSync(statePath, JSON.stringify(Object.fromEntries(store.entries()), null, 2));
  },
};

let coordinatorInstance = null;

const env = {
  ...process.env,
  SHORT_HOST: process.env.SHORT_HOST || "localhost:8787",
  PRIMARY_MODEL: process.env.PRIMARY_MODEL || "gemini-3.5-flash-lite",
  COORDINATOR: {
    idFromName(name) {
      return name;
    },
    get() {
      if (!coordinatorInstance) {
        coordinatorInstance = new PathwayCoordinator({ storage }, env);
      }
      return coordinatorInstance;
    },
  },
};

const PORT = Number(process.env.PORT || 8787);

const server = http.createServer(async (req, res) => {
  try {
    const chunks = [];
    for await (const chunk of req) {
      chunks.push(chunk);
    }
    const bodyBuffer = Buffer.concat(chunks);
    const origin = `http://${req.headers.host || `localhost:${PORT}`}`;
    const url = new URL(req.url || "/", origin);

    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (Array.isArray(v)) {
        for (const item of v) headers.append(k, item);
      } else if (v !== undefined) {
        headers.set(k, v);
      }
    }

    const init = {
      method: req.method,
      headers,
    };
    if (req.method !== "GET" && req.method !== "HEAD" && bodyBuffer.length > 0) {
      init.body = bodyBuffer;
    }

    const webReq = new Request(url.toString(), init);
    const webRes = await worker.fetch(webReq, env);

    res.statusCode = webRes.status;
    webRes.headers.forEach((value, key) => {
      if (key.toLowerCase() === "set-cookie") {
        const existing = res.getHeader("Set-Cookie");
        if (existing) {
          res.setHeader("Set-Cookie", Array.isArray(existing) ? [...existing, value] : [existing, value]);
        } else {
          res.setHeader("Set-Cookie", value);
        }
      } else {
        res.setHeader(key, value);
      }
    });

    const outBuf = Buffer.from(await webRes.arrayBuffer());
    res.end(outBuf);
  } catch (err) {
    res.statusCode = 500;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ ok: false, error: err?.message || "Internal Server Error" }));
  }
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Backend server listening on http://localhost:${PORT}`);
});
