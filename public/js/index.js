const payloadSelect = document.getElementById('payloadSelect');
const payloadBox = document.getElementById('payloadBox');
const generateBtn = document.getElementById('generateBtn');
const loadPayloadButton = document.getElementById('loadPayload');
const redirectButton = document.getElementById('redirectBtn');
const syncOriginButton = document.getElementById('syncOriginBtn');
const appOriginNode = document.getElementById('appOrigin');
const builderMessage = document.getElementById('builderMessage');
const jsonState = document.getElementById('jsonState');
const resultSection = document.getElementById('sessionResult');
const responseBox = document.getElementById('responseBox');
const jwtPayload = document.getElementById('jwtPayload');
const paymentTypes = document.getElementById('paymentTypes');
const expirationTime = document.getElementById('expirationTime');
const sdkVersion = document.getElementById('sdkVersion');
const displayMode = document.getElementById('displayMode');
const sessionSummary = document.getElementById('sessionSummary');

let appConfig = { appOrigin: window.location.origin, defaultPayload: 'pan-entry.json' };

function pretty(value) {
  return JSON.stringify(value, null, 2);
}

function setMessage(message = '', type = '') {
  builderMessage.textContent = message;
  builderMessage.className = `inline-message ${type}`;
}

function getPayloadData() {
  return JSON.parse(payloadBox.value);
}

function selectedDisplayMode() {
  return document.querySelector('input[name="uc-display-mode"]:checked')?.value === 'EMBEDDED'
    ? 'EMBEDDED'
    : 'SIDEBAR';
}

function displayModeLabel(mode) {
  return mode === 'EMBEDDED' ? 'Embedded' : 'Sidebar';
}

function contextData(jwtPayloadValue) {
  const contexts = Array.isArray(jwtPayloadValue?.ctx) ? jwtPayloadValue.ctx : [];
  return contexts.map((item) => item?.data).find((value) => value && typeof value === 'object') || {};
}

function updateJsonState() {
  try {
    const payload = getPayloadData();
    const origins = Array.isArray(payload.targetOrigins) ? payload.targetOrigins : [];
    const originMatches = origins.includes(window.location.origin);
    jsonState.textContent = originMatches ? 'Ready' : 'Origin needs sync';
    jsonState.className = `state-pill ${originMatches ? 'success' : 'warning'}`;
    generateBtn.disabled = !originMatches;
    if (!originMatches) setMessage(`targetOrigins must include ${window.location.origin}.`, 'warning');
    else if (builderMessage.classList.contains('warning')) setMessage('');
  } catch (error) {
    jsonState.textContent = 'Invalid JSON';
    jsonState.className = 'state-pill error';
    generateBtn.disabled = true;
    setMessage(`Fix JSON before generating: ${error.message}`, 'error');
  }
}

function syncOrigin() {
  try {
    const payload = getPayloadData();
    payload.targetOrigins = [window.location.origin];
    payloadBox.value = pretty(payload);
    updateJsonState();
    setMessage(`targetOrigins updated to ${window.location.origin}.`, 'success');
  } catch (error) {
    setMessage(`Unable to sync origin: ${error.message}`, 'error');
  }
}

async function loadSelectedPayload() {
  const fileName = payloadSelect.value;
  if (!fileName) return;
  const response = await fetch(`api/payload-files/${encodeURIComponent(fileName)}`);
  if (!response.ok) throw new Error(await response.text());
  payloadBox.value = await response.text();
  syncOrigin();
  setMessage(`Loaded ${fileName}.`, 'success');
}

async function loadPayloadFiles() {
  const response = await fetch('api/payload-files');
  const data = await response.json();
  if (!data.ok) throw new Error(data.message || 'Unable to load payload files.');

  payloadSelect.innerHTML = data.files.map((file) => `<option value="${file}">${file}</option>`).join('');
  payloadSelect.value = data.files.includes(appConfig.defaultPayload)
    ? appConfig.defaultPayload
    : data.files[0] || '';
  await loadSelectedPayload();
}

function saveSession(data, mode) {
  const payload = data.decoded?.payload || {};
  const ctx = contextData(payload);
  sessionStorage.setItem('ucCaptureContextJwt', data.captureContext);
  sessionStorage.setItem('clientLibrary', ctx.clientLibrary || '');
  sessionStorage.setItem('clientLibraryIntegrity', ctx.clientLibraryIntegrity || '');
  sessionStorage.setItem('totalAmount', ctx.orderInformation?.amountDetails?.totalAmount || '100.00');
  sessionStorage.setItem('currency', ctx.orderInformation?.amountDetails?.currency || 'USD');
  sessionStorage.setItem('ucDisplayMode', mode);
  sessionStorage.setItem('ucSessionMeta', JSON.stringify({
    appOrigin: window.location.origin,
    displayMode: mode,
    paymentTypes: ctx.allowedPaymentTypes || payload.allowedPaymentTypes || [],
    exp: payload.exp || null,
    clientVersion: ctx.clientVersion || null
  }));
}

function showSessionResult(data, mode) {
  const jwt = data.decoded?.payload || {};
  const ctx = contextData(jwt);
  const types = ctx.allowedPaymentTypes || jwt.allowedPaymentTypes || [];
  const expiration = jwt.exp ? new Date(jwt.exp * 1000).toLocaleString() : 'Not provided';

  responseBox.textContent = pretty({
    ok: data.ok,
    cyberSourceStatusCode: data.cyberSourceStatusCode,
    effectiveTargetOrigin: data.effectiveTargetOrigin,
    cyberSourceResponse: data.cyberSourceResponse
  });
  jwtPayload.textContent = pretty(jwt);
  displayMode.textContent = displayModeLabel(mode);
  paymentTypes.textContent = types.length ? types.join(', ') : 'Not provided';
  expirationTime.textContent = expiration;
  sdkVersion.textContent = ctx.clientVersion || 'Provided in session';
  sessionSummary.textContent = `A transaction-specific session was created for ${data.effectiveTargetOrigin || window.location.origin}. ${displayModeLabel(mode)} mode will mount automatically on Checkout.`;
  resultSection.hidden = false;
  resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function generateCaptureContext() {
  updateJsonState();
  if (generateBtn.disabled) return;

  let payload;
  try {
    payload = getPayloadData();
  } catch {
    return;
  }

  const mode = selectedDisplayMode();
  generateBtn.disabled = true;
  generateBtn.classList.add('is-loading');
  setMessage('Creating Capture Context through the local HTTPS server…', 'info');
  resultSection.hidden = true;

  try {
    const response = await fetch('api/capture-context-v1', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ captureContextRequest: pretty(payload) })
    });
    const data = await response.json();
    if (!response.ok || !data.ok) throw new Error(data.error || data.message || 'CyberSource did not create a Capture Context.');

    saveSession(data, mode);
    showSessionResult(data, mode);
    setMessage(`Capture Context created. ${displayModeLabel(mode)} mode is ready for Checkout.`, 'success');
  } catch (error) {
    setMessage(error.message, 'error');
  } finally {
    generateBtn.classList.remove('is-loading');
    updateJsonState();
  }
}

async function bootstrap() {
  try {
    const response = await fetch('api/config');
    const data = await response.json();
    if (data.ok) appConfig = data;
  } catch {
    // The page can still validate against its own browser origin for local development.
  }
  appOriginNode.textContent = window.location.origin;
  await loadPayloadFiles();
}

payloadBox.addEventListener('input', updateJsonState);
loadPayloadButton.addEventListener('click', () => loadSelectedPayload().catch((error) => setMessage(error.message, 'error')));
syncOriginButton.addEventListener('click', syncOrigin);
generateBtn.addEventListener('click', generateCaptureContext);
redirectButton.addEventListener('click', () => { window.location.href = 'checkout'; });

bootstrap().catch((error) => setMessage(error.message, 'error'));
