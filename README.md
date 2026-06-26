# CyberSource Unified Checkout v1 — `/nodedemo` automatic mount

This Node.js demo creates a CyberSource Unified Checkout Capture Context using a direct HTTP Signature request, then mounts Unified Checkout automatically on the Checkout page.

```text
Node local backend
  -> POST https://apitest.cybersource.com/uc/v1/sessions
  -> Capture Context JWT
  -> browser loads UnifiedCheckout.js from clientLibrary in that JWT
  -> browser automatically calls createCheckout({ autoProcessing: true }) and mount(...)
```

It does not use a CyberSource REST SDK, Caddy, or `mkcert`.

## Changes in this revision

- The canonical landing URL is now `https://localhost:8888/nodedemo`.
  - `https://localhost:8888/` redirects to `/nodedemo`.
  - Static files and APIs are scoped under `/nodedemo`.
- The Capture Context page now includes a **Unified Checkout display mode** selection:
  - **Sidebar** mounts payment selection using `checkout.mount('#uc-mount')`.
  - **Embedded** mounts payment selection and payment screen using `checkout.mount({ paymentSelection, paymentScreen })`.
- The selected mode is stored in `sessionStorage` for the current browser tab when the Capture Context is created.
- Checkout no longer includes local payment-method or display-mode controls.
- As soon as Checkout loads the Unified Checkout SDK, it calls:

  ```js
  const unifiedCheckout = await window.VAS.UnifiedCheckout(captureContextJwt);
  const checkout = await unifiedCheckout.createCheckout({ autoProcessing: true });
  ```

  and mounts the selected display mode immediately.
- When Unified Checkout returns a result, the same UC mount area is replaced with a success or review card and the returned payload.
- The Capture Context and Checkout pages have been rebuilt with an updated responsive light UI.

## Prerequisites

- Node.js 18 or later
- OpenSSL available on `PATH` (`openssl version`)
- Valid CyberSource sandbox credentials in `.env`

## Run on Windows

```powershell
Copy-Item .env.example .env
notepad .env

# Only needed when node_modules is missing.
npm install

# Create and trust the local certificate once.
npm run cert
npm run cert:check

npm start
```

Open the demo at:

```text
https://localhost:8888/nodedemo
```

The `.env` values still use an **origin**, not a URL path:

```ini
APP_ORIGIN=https://localhost:8888
HTTPS_PORT=8888
```

`targetOrigins` must include `https://localhost:8888`, not `https://localhost:8888/nodedemo`, because Capture Context target origins are browser origins. Use **Sync target origin** in the builder after changing the port or host.

## HTTPS certificate troubleshooting

If the browser still says **Not secure** after `npm run cert`:

1. Close all Chrome/Edge windows.
2. Run `npm run cert` again in a normal PowerShell window.
3. Verify the generated certificate:

   ```powershell
   npm run cert:check
   ```

4. If necessary, import the CA manually:

   ```powershell
   certutil -user -addstore Root ".\certs\uc-local-dev-ca.crt"
   ```

5. Reopen the browser and use exactly `https://localhost:8888/nodedemo`.

The `certs/` directory is development-only material. Do not commit it or deploy it.
