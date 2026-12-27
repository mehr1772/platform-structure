# Architecture Overview (Template)

```mermaid
flowchart LR
    AdminPhone["Android Admin App (Biometric + Hardware Keystore)"] -->|HTTPS Challenge-Response| Edge["Backend Worker (Placeholder)"]
    AdminWeb["Web Admin UI (/admin)"] -->|HTTPS HttpOnly Cookie| Edge
    Edge --> DO["Coordinator Durable Object (Pathways & Devices)"]
    Edge --> KV["Object/KV Store (Client Bundle Placeholders)"]
    Desktop["Desktop Client (Alt+L / Alt+Z / Alt+P / Alt+M)"] -->|HTTPS + Session Token| Edge
    Alias["Optional Alias Worker"] -->|Service Binding| Edge
```

## Components

1. **Desktop Client (`desktop_client/`)**
   - Captures the active monitor under the cursor on `Alt+L`.
   - Displays a temporary visual overlay indicator while holding `Alt+Z`.
   - Sends heartbeat/session checks to a configured backend placeholder.
   - Cleans up local session state on `Alt+M`.

2. **Backend Worker (`backend_worker/`)**
   - Holds placeholder configuration for authenticated endpoints (`/health`, `/solve`, `/session`, `/bundle.zip`).
   - Exposes placeholder admin and device-binding routes (`/admin`, `/api/admin/*`, `/.well-known/assetlinks.json`).
   - Uses a single Durable Object coordinator skeleton for pathways, timers, single-use pairing codes, and hardware device keys.

3. **Alias Worker (`alias_worker/`)**
   - Thin forwarding skeleton that hides admin routes and delegates pathway requests over a service binding.

4. **Mobile Admin App (`mobile_admin_android/`)**
   - Declares minimal permissions (`INTERNET`, `USE_BIOMETRIC`).
   - Generates a non-exportable ECDSA P-256 keypair inside Android Keystore.
   - Locks the UI with `BiometricPrompt`, `FLAG_SECURE`, background privacy curtain, and strict HTTPS host allowlist.
