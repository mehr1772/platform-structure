# Platform Structure (Template Only)

Non-runnable architectural skeleton showing how the platform components fit together.

> **Important:** This archive contains **no API keys, no live server URLs, no real Cloudflare IDs, no signing keystores, no ready-to-run executables/bundles, and no connected server logic**. All endpoints, tokens, and handlers are placeholders/stubs only.

## Directory Layout

- `desktop_client/` — Windows desktop client skeleton (`Alt+L` capture, hold `Alt+Z` overlay dot, `Alt+P` ping, `Alt+M` quit/cleanup). No API keys or live server connections.
- `backend_worker/` — Edge API proxy, Durable Object pathway/device coordinator, and admin dashboard template (placeholder bindings and routes only).
- `alias_worker/` — Optional short-host forwarding Worker skeleton via service binding.
- `mobile_admin_android/` — Android admin app structural skeleton (pairing, hardware keystore ECDSA P-256 auth, biometric lock, hardened WebView). No APK/AAB/keystore included.
- `docs/architecture.md` — High-level component and security flow overview.

## Excluded Intentionally

- Real `.env`, API keys, tokens, passwords, and signing certificates
- Live domains, Cloudflare account/zone/KV/DO IDs, and deployment scripts
- Runnable binaries, embedded Python `runtime/`, packaged ZIP bundles, `.apk`/`.aab` builds
- Secondary overlay layout and its associated keyboard shortcut modules
