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
    body { font-family: system-ui, sans-serif; background: #0b1120; color: #e2e8f0; margin: 0; padding: 24px; }
    main { max-width: 820px; margin: 0 auto; }
    .card { background: #111827; border: 1px solid #1f2937; border-radius: 10px; padding: 16px; margin-bottom: 16px; }
    input, button { padding: 8px 12px; border-radius: 6px; border: 1px solid #334155; background: #0f172a; color: #e2e8f0; }
    button { background: #2563eb; border-color: #2563eb; cursor: pointer; }
    button.secondary { background: #334155; border-color: #475569; }
    button.danger { background: #dc2626; border-color: #dc2626; }
    table { width: 100%; border-collapse: collapse; margin-top: 12px; font-size: 14px; }
    th, td { text-align: left; padding: 8px; border-bottom: 1px solid #1f2937; }
    .row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .hidden { display: none; }
    .muted { color: #94a3b8; font-size: 13px; }
  </style>
</head>
<body>
  <main>
    <h1>Pathway Manager</h1>
    <p class="muted">Host: ${safeHost}</p>

    <section id="loginCard" class="card">
      <h2>Admin Login</h2>
      <div class="row">
        <input id="password" type="password" placeholder="Admin password (default: admin123)" />
        <button onclick="login()">Login</button>
      </div>
      <p id="loginMsg" class="muted"></p>
    </section>

    <section id="dash" class="hidden">
      <div class="card">
        <div class="row" style="justify-content: space-between;">
          <h2>Pathways</h2>
          <button class="secondary" onclick="logout()">Logout</button>
        </div>
        <div class="row">
          <input id="newCode" placeholder="Code (optional)" />
          <input id="newLabel" placeholder="Label" />
          <input id="newDuration" type="number" value="3600" style="width: 110px;" />
          <button onclick="createPathway()">Create Pathway</button>
        </div>
        <table>
          <thead><tr><th>Code</th><th>Label</th><th>Status</th><th>Session Token</th><th>Actions</th></tr></thead>
          <tbody id="pathwayRows"></tbody>
        </table>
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

    async function loadPathways() {
      const { status, data } = await api("/api/admin/pathways");
      if (status === 401) {
        document.getElementById("loginCard").classList.remove("hidden");
        document.getElementById("dash").classList.add("hidden");
        return;
      }
      document.getElementById("loginCard").classList.add("hidden");
      document.getElementById("dash").classList.remove("hidden");
      const tbody = document.getElementById("pathwayRows");
      tbody.innerHTML = (data.pathways || []).map((p) => \`
        <tr>
          <td><code>\${p.code}</code></td>
          <td>\${p.label}</td>
          <td>\${p.status}</td>
          <td><code>\${p.session_token}</code></td>
          <td class="row">
            <button class="secondary" onclick="togglePathway('\${p.code}', '\${p.status}')">\${p.status === 'active' ? 'Restrict' : 'Reopen'}</button>
            <button class="danger" onclick="deletePathway('\${p.code}')">Delete</button>
          </td>
        </tr>
      \`).join("");
    }

    async function login() {
      const password = document.getElementById("password").value;
      const { status, data } = await api("/api/admin/login", "POST", { password });
      if (status === 200) {
        document.getElementById("loginMsg").textContent = "";
        await loadPathways();
      } else {
        document.getElementById("loginMsg").textContent = data.error || "Login failed";
      }
    }

    async function logout() {
      await api("/api/admin/logout", "POST", {});
      await loadPathways();
    }

    async function createPathway() {
      await api("/api/admin/pathways", "POST", {
        code: document.getElementById("newCode").value,
        label: document.getElementById("newLabel").value,
        duration_sec: Number(document.getElementById("newDuration").value || 3600),
      });
      await loadPathways();
    }

    async function togglePathway(code, status) {
      await api(status === "active" ? "/api/admin/pathways/restrict" : "/api/admin/pathways/reopen", "POST", { code });
      await loadPathways();
    }

    async function deletePathway(code) {
      await api("/api/admin/pathways/delete", "POST", { code });
      await loadPathways();
    }

    loadPathways();
  </script>
</body>
</html>`;
}
