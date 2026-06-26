require('dotenv').config();

const fs = require('fs');
const path = require('path');
const https = require('https');
const express = require('express');
const { makeSignature } = require('./lib/httpSignature');

const app = express();
const HTTPS_PORT = Number(process.env.HTTPS_PORT || process.env.PORT || 8888);
const HTTPS_HOST = process.env.HTTPS_HOST || '0.0.0.0';
const PAYLOAD_DIR = path.join(__dirname, 'payloads');
const PUBLIC_DIR = path.join(__dirname, 'public');
const DEMO_PATH = '/nodedemo';
const APP_ORIGIN = normalizeOrigin(process.env.APP_ORIGIN || process.env.CYBS_TARGET_ORIGIN || `https://localhost:${HTTPS_PORT}`);

app.disable('x-powered-by');
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

function normalizeOrigin(value) {
  try {
    const url = new URL(value);
    return url.origin;
  } catch {
    throw new Error(`APP_ORIGIN must be a valid absolute origin. Received: ${value}`);
  }
}

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required .env value: ${name}`);
  return value;
}

function listPayloadFiles() {
  return fs.readdirSync(PAYLOAD_DIR)
    .filter((file) => file.toLowerCase().endsWith('.json'))
    .sort();
}

function readPayloadFile(fileName) {
  if (!/^[a-zA-Z0-9._-]+\.json$/.test(fileName)) {
    throw new Error('Invalid payload file name.');
  }

  const fullPath = path.resolve(PAYLOAD_DIR, fileName);
  const payloadRoot = `${path.resolve(PAYLOAD_DIR)}${path.sep}`;
  if (!fullPath.startsWith(payloadRoot)) throw new Error('Invalid payload path.');
  return fs.readFileSync(fullPath, 'utf8');
}

function parsePayload(payloadText) {
  const source = payloadText && payloadText.trim()
    ? payloadText
    : readPayloadFile(process.env.DEFAULT_PAYLOAD || 'pan-entry.json');
  return JSON.parse(source);
}

function validateTargetOrigin(payload) {
  const targetOrigins = payload && payload.targetOrigins;
  if (!Array.isArray(targetOrigins) || !targetOrigins.length) {
    throw new Error(`Capture Context payload must include targetOrigins containing ${APP_ORIGIN}.`);
  }

  const normalizedOrigins = targetOrigins.map((origin) => {
    try { return normalizeOrigin(origin); } catch { return String(origin); }
  });

  if (!normalizedOrigins.includes(APP_ORIGIN)) {
    throw new Error(`targetOrigins must include the browser origin ${APP_ORIGIN}. Use “Sync current origin” in the builder after changing APP_ORIGIN.`);
  }
}

function decodeJwt(jwt) {
  try {
    const [header, payload] = jwt.split('.');
    return {
      header: JSON.parse(Buffer.from(header, 'base64url').toString('utf8')),
      payload: JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    };
  } catch {
    return { header: null, payload: null };
  }
}

function postCaptureContextDirect(requestObj) {
  return new Promise((resolve, reject) => {
    const host = requireEnv('CYBS_RUN_ENVIRONMENT');
    const merchantId = requireEnv('CYBS_MERCHANT_ID');
    const keyId = requireEnv('CYBS_KEY_ID');
    const sharedSecret = requireEnv('CYBS_SHARED_SECRET');

    const method = 'POST';
    const pathName = '/uc/v1/sessions';
    const body = JSON.stringify(requestObj);
    const signature = makeSignature({ method, path: pathName, host, merchantId, keyId, sharedSecret, body });

    const requestOptions = {
      hostname: host,
      port: 443,
      path: pathName,
      method,
      headers: {
        host,
        date: signature.date,
        digest: signature.digest,
        signature: signature.signatureHeader,
        'v-c-merchant-id': merchantId,
        'content-type': 'application/json',
        accept: 'application/jwt, application/json, text/plain',
        'content-length': Buffer.byteLength(body)
      }
    };

    const cybsRequest = https.request(requestOptions, (cybsResponse) => {
      let raw = '';
      cybsResponse.setEncoding('utf8');
      cybsResponse.on('data', (chunk) => { raw += chunk; });
      cybsResponse.on('end', () => {
        const contentType = String(cybsResponse.headers['content-type'] || '');
        let parsed = raw;
        if (contentType.includes('application/json')) {
          try { parsed = JSON.parse(raw); } catch { /* Leave raw response untouched. */ }
        }

        resolve({
          statusCode: cybsResponse.statusCode || 500,
          headers: cybsResponse.headers,
          raw,
          parsed,
          debug: {
            endpoint: `https://${host}${pathName}`,
            signedHeaders: ['host', 'date', '(request-target)', 'digest', 'v-c-merchant-id']
          }
        });
      });
    });

    cybsRequest.setTimeout(30_000, () => {
      cybsRequest.destroy(new Error('CyberSource request timed out after 30 seconds.'));
    });
    cybsRequest.on('error', reject);
    cybsRequest.write(body);
    cybsRequest.end();
  });
}

// API is deliberately scoped under /nodedemo so the demo can be hosted below one path.
app.get(`${DEMO_PATH}/api/config`, (_req, res) => {
  res.json({
    ok: true,
    appOrigin: APP_ORIGIN,
    demoPath: DEMO_PATH,
    defaultPayload: process.env.DEFAULT_PAYLOAD || 'pan-entry.json'
  });
});

app.get(`${DEMO_PATH}/api/payload-files`, (_req, res) => {
  try {
    res.json({ ok: true, files: listPayloadFiles() });
  } catch (error) {
    res.status(500).json({ ok: false, message: error.message });
  }
});

app.get(`${DEMO_PATH}/api/payload-files/:fileName`, (req, res) => {
  try {
    res.type('application/json').send(readPayloadFile(req.params.fileName));
  } catch (error) {
    res.status(400).json({ ok: false, message: error.message });
  }
});

app.post(`${DEMO_PATH}/api/capture-context-v1`, async (req, res) => {
  try {
    const requestObj = parsePayload(req.body.captureContextRequest || req.body.payload || '');
    validateTargetOrigin(requestObj);

    const result = await postCaptureContextDirect(requestObj);
    const jwt = typeof result.parsed === 'string'
      ? result.parsed
      : (result.parsed && (result.parsed.captureContext || result.parsed.token || result.parsed.jwt)) || result.raw;
    const decoded = typeof jwt === 'string' && jwt.split('.').length === 3 ? decodeJwt(jwt) : null;
    const ok = result.statusCode >= 200 && result.statusCode < 300;

    res.status(ok ? 200 : result.statusCode).json({
      ok,
      captureContext: jwt,
      decoded,
      cyberSourceStatusCode: result.statusCode,
      cyberSourceResponse: result.parsed,
      effectiveTargetOrigin: APP_ORIGIN,
      debug: result.debug
    });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: 'Unable to create the Unified Checkout Capture Context.',
      error: error.message
    });
  }
});

// Keep the old root address harmless, while making /nodedemo the canonical entry point.
app.get('/', (_req, res) => res.redirect(302, DEMO_PATH));
app.get([DEMO_PATH, `${DEMO_PATH}/`], (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'index.html')));
app.get(`${DEMO_PATH}/checkout`, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'checkout.html')));
app.use(DEMO_PATH, express.static(PUBLIC_DIR, { etag: false, maxAge: 0, index: false }));

const keyPath = path.join(__dirname, 'certs', 'localhost-key.pem');
const certPath = path.join(__dirname, 'certs', 'localhost.pem');
if (!fs.existsSync(keyPath) || !fs.existsSync(certPath)) {
  console.error('Missing trusted local HTTPS certificate. Run: npm run cert');
  process.exit(1);
}

https.createServer({
  key: fs.readFileSync(keyPath),
  cert: fs.readFileSync(certPath),
  minVersion: 'TLSv1.2'
}, app).listen(HTTPS_PORT, HTTPS_HOST, () => {
  console.log(`Unified Checkout demo: ${APP_ORIGIN}${DEMO_PATH}`);
  console.log(`Listening on https://${HTTPS_HOST}:${HTTPS_PORT}`);
  console.log(`Capture Context endpoint: https://${process.env.CYBS_RUN_ENVIRONMENT || 'apitest.cybersource.com'}/uc/v1/sessions`);
});
