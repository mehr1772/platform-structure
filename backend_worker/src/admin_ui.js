export function renderAdminManifest() {
  return JSON.stringify(
    {
      name: "Admin Pathway Manager",
      short_name: "Admin",
      start_url: "/admin",
      scope: "/admin",
      display: "standalone",
      background_color: "#0b1120",
      theme_color: "#0b1120",
    },
    null,
    2,
  );
}

export function renderAdminHtml({ shortHost = "localhost" } = {}) {
  const safeHost = String(shortHost).replace(/[^a-zA-Z0-9.:-]/g, "");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <link rel="manifest" href="/admin/manifest.webmanifest" />
  <title>Pathway Admin</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 24px; }
    main { max-width: 920px; margin: 0 auto; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    input, button { padding: 8px 12px; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; }
    button { background: #2563eb; border-color: #2563eb; cursor: pointer; font-weight: 500; }
    button.secondary { background: #334155; border-color: #475569; }
    button.danger { background: #dc2626; border-color: #dc2626; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid #1f2937; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .hidden { display: none; }
    .muted { color: #94a3b8; font-size: 13px; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 12px; background: #1e293b; }
    .badge.ok { background: #14532d; color: #86efac; }
    .badge.warn { background: #7f1d1d; color: #fca5a5; }
    pre { background: #020617; padding: 10px; border-radius: 6px; overflow-x: auto; font-size: 12px; }
  </style>
</head>
<body>
  <main>
    <div class="row" style="justify-content: space-between; margin-bottom: 12px;">
      <div>
        <h1 style="margin: 0;">Pathway Admin</h1>
        <p class="muted" style="margin: 4px 0 0;">Host: ${safeHost} <span id="healthBadge" class="badge">Checking...</span></p>
      </div>
      <button id="logoutBtn" class="secondary hidden" onclick="logout()">Logout</button>
    </div>

    <section id="loginCard" class="card">
      <h2>Admin Login</h2>
      <div class="row">
        <input id="password" type="password" placeholder="Admin password (default: admin123)" onkeydown="if(event.key==='Enter')login()" />
        <button onclick="login()">Login</button>
      </div>
      <p id="loginMsg" class="muted"></p>
    </section>

    <section id="dash" class="hidden">
      <div class="card">
        <h2>Pathways</h2>
        <div class="row">
          <input id="newCode" placeholder="Code (optional)" />
          <input id="newLabel" placeholder="Label" />
          <input id="newDuration" type="number" value="3600" style="width: 110px;" title="Duration (seconds)" />
          <button onclick="createPathway()">Create Pathway</button>
        </div>
        <table>
          <thead><tr><th>Code</th><th>Label</th><th>Status</th><th>Session Token</th><th>Actions</th></tr></thead>
          <tbody id="pathwayRows"></tbody>
        </table>
      </div>

      <div class="card">
        <h2>Authorized Devices</h2>
        <div class="row">
          <input id="deviceLabel" placeholder="Device label (e.g. Pixel 9)" />
          <button onclick="createPairCode()">Generate Pair Code</button>
          <span id="pairResult" class="muted"></span>
        </div>
        <table>
          <thead><tr><th>ID</th><th>Name</th><th>Platform</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody id="deviceRows"></tbody>
        </table>
      </div>

      <div class="card">
        <h2>Quick AI Solve Test</h2>
        <div class="row">
          <input id="testPrompt" placeholder="Enter test prompt (e.g. 2 + 2 = ?)" style="flex: 1; min-width: 240px;" />
          <button onclick="runSolveTest()">Test /solve</button>
        </div>
        <pre id="solveOut" class="hidden"></pre>
      </div>
    </section>
  </main>

  <script>
    async function api(path, method = "GET", body) {
      const res = await fetch(path, {
        method,
        headers: body ? { "Content-Type": "application/json" } : {},
        body: body ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, data: await res.json().catch(() => ({})) };
    }

    async function loadHealth() {
      const badge = document.getElementById("healthBadge");
      try {
        const { status, data } = await api("/health");
        if (status === 200 && data.ok) {
          badge.textContent = data.model + " (" + data.keys_configured + " keys)";
          badge.className = "badge ok";
        } else {
          badge.textContent = "Offline";
          badge.className = "badge warn";
        }
      } catch {
        badge.textContent = "Error";
        badge.className = "badge warn";
      }
    }

    async function loadDashboard() {
      const { status, data } = await api("/api/admin/pathways");
      if (status === 401) {
        document.getElementById("loginCard").classList.remove("hidden");
        document.getElementById("dash").classList.add("hidden");
        document.getElementById("logoutBtn").classList.add("hidden");
        return;
      }
      document.getElementById("loginCard").classList.add("hidden");
      document.getElementById("dash").classList.remove("hidden");
      document.getElementById("logoutBtn").classList.remove("hidden");

      const tbody = document.getElementById("pathwayRows");
      tbody.innerHTML = (data.pathways || []).map((p) => \`
        <tr>
          <td><code>\${p.code}</code></td>
          <td>\${p.label}</td>
          <td><span class="badge \${p.status === 'active' ? 'ok' : 'warn'}">\${p.status}</span></td>
          <td><code>\${p.session_token}</code></td>
          <td class="row">
            <button class="secondary" onclick="togglePathway('\${p.code}', '\${p.status}')">\${p.status === 'active' ? 'Restrict' : 'Reopen'}</button>
            <button class="secondary" onclick="extendTimer('\${p.code}')">+1h</button>
            <button class="danger" onclick="deletePathway('\${p.code}')">Delete</button>
          </td>
        </tr>
      \`).join("") || "<tr><td colspan='5' class='muted'>No pathways yet</td></tr>";

      const devRes = await api("/api/admin/devices");
      const dbody = document.getElementById("deviceRows");
      dbody.innerHTML = (devRes.data.devices || []).map((d) => \`
        <tr>
          <td><code>\${d.device_id}</code></td>
          <td>\${d.name}</td>
          <td>\${d.platform}</td>
          <td><span class="badge \${d.status === 'active' ? 'ok' : 'warn'}">\${d.status}</span></td>
          <td class="row">
            <button class="secondary" onclick="toggleDevice('\${d.device_id}', '\${d.status}')">\${d.status === 'active' ? 'Revoke' : 'Activate'}</button>
            <button class="danger" onclick="deleteDevice('\${d.device_id}')">Delete</button>
          </td>
        </tr>
      \`).join("") || "<tr><td colspan='5' class='muted'>No devices yet</td></tr>";
    }

    async function login() {
      const password = document.getElementById("password").value;
      const { status, data } = await api("/api/admin/login", "POST", { password });
      if (status === 200) {
        document.getElementById("loginMsg").textContent = "";
        await loadDashboard();
      } else {
        document.getElementById("loginMsg").textContent = data.error || "Login failed";
      }
    }

    async function logout() {
      await api("/api/admin/logout", "POST", {});
      await loadDashboard();
    }

    async function createPathway() {
      await api("/api/admin/pathways", "POST", {
        code: document.getElementById("newCode").value,
        label: document.getElementById("newLabel").value,
        duration_sec: Number(document.getElementById("newDuration").value || 3600),
      });
      await loadDashboard();
    }

    async function togglePathway(code, status) {
      await api(status === "active" ? "/api/admin/pathways/restrict" : "/api/admin/pathways/reopen", "POST", { code });
      await loadDashboard();
    }

    async function extendTimer(code) {
      await api("/api/admin/pathways/timer", "POST", { code, duration_sec: 3600 });
      await loadDashboard();
    }

    async function deletePathway(code) {
      await api("/api/admin/pathways/delete", "POST", { code });
      await loadDashboard();
    }

    async function createPairCode() {
      const label = document.getElementById("deviceLabel").value || "Admin Device";
      const { data } = await api("/api/admin/devices/pair", "POST", { label });
      document.getElementById("pairResult").textContent = data?.pair_code?.code
        ? "Pair Code: " + data.pair_code.code + " (valid 10m)"
        : "Error";
    }

    async function toggleDevice(device_id, status) {
      await api(status === "active" ? "/api/admin/devices/revoke" : "/api/admin/devices/activate", "POST", { device_id });
      await loadDashboard();
    }

    async function deleteDevice(device_id) {
      await api("/api/admin/devices/delete", "POST", { device_id });
      await loadDashboard();
    }

    async function runSolveTest() {
      const prompt = document.getElementById("testPrompt").value.trim();
      if (!prompt) return;
      const out = document.getElementById("solveOut");
      out.classList.remove("hidden");
      out.textContent = "Running...";
      const { data } = await api("/solve", "POST", { prompt });
      out.textContent = JSON.stringify(data, null, 2);
    }

    loadHealth();
    loadDashboard();
  </script>
</body>
</html>`;
}
