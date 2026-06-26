const jwt = sessionStorage.getItem('ucCaptureContextJwt');
const logBox = document.getElementById('ucScriptLog');
const paymentStatus = document.getElementById('paymentStatus');
const ucState = document.getElementById('ucState');
const ucContainer = document.getElementById('uc-container');
const ucMount = document.getElementById('uc-mount');
const modeBadge = document.getElementById('modeBadge');

let ucStarted = false;
const selectedMode = sessionStorage.getItem('ucDisplayMode') === 'EMBEDDED' ? 'EMBEDDED' : 'SIDEBAR';

function log(message) {
  const time = new Date().toLocaleTimeString();
  logBox.textContent += `[${time}] ${message}\n`;
  logBox.scrollTop = logBox.scrollHeight;
}

function setStatus(message, type = 'info') {
  paymentStatus.textContent = message;
  paymentStatus.className = `payment-status ${type}`;
}

function setUcState(value, state = 'waiting') {
  ucState.textContent = value;
  ucState.className = `loading-chip ${state}`;
}

function modeLabel() {
  return selectedMode === 'EMBEDDED' ? 'Embedded' : 'Sidebar';
}

function decodeJwtPayload(token) {
  const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  return JSON.parse(atob(payload));
}

function getResultValue(result) {
  if (typeof result === 'string' && result.split('.').length === 3) return decodeJwtPayload(result);
  if (typeof result === 'object' && result) return result;
  return { raw: result };
}

function isSuccessfulStatus(status) {
  return ['AUTHORIZED', 'COMPLETED', 'SUCCESS'].includes(String(status).toUpperCase());
}

function createResultCard({ title, message, payload, success }) {
  ucMount.className = `uc-mount uc-result ${success ? 'is-success' : 'is-error'}`;
  ucMount.replaceChildren();

  const icon = document.createElement('div');
  icon.className = 'result-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = success ? '✓' : '!';

  const copy = document.createElement('div');
  copy.className = 'result-copy';
  const eyebrow = document.createElement('p');
  eyebrow.className = 'eyebrow';
  eyebrow.textContent = success ? 'Payment result' : 'Payment could not start';
  const heading = document.createElement('h3');
  heading.textContent = title;
  const description = document.createElement('p');
  description.textContent = message;
  copy.append(eyebrow, heading, description);

  const actions = document.createElement('div');
  actions.className = 'result-actions';
  const newSessionButton = document.createElement('button');
  newSessionButton.type = 'button';
  newSessionButton.className = success ? 'secondary-button' : 'primary-button';
  newSessionButton.textContent = 'Create new session';
  newSessionButton.addEventListener('click', () => { window.location.href = './'; });
  actions.appendChild(newSessionButton);

  const detail = document.createElement('details');
  detail.className = 'result-details';
  const summary = document.createElement('summary');
  summary.textContent = 'Show hosted checkout result';
  const pre = document.createElement('pre');
  pre.textContent = JSON.stringify(payload, null, 2);
  detail.append(summary, pre);

  ucMount.append(icon, copy, actions, detail);
}

function showResult(result) {
  const value = getResultValue(result);
  const status = String(value.status || value.outcome || 'Completed').toUpperCase();
  const success = isSuccessfulStatus(status);

  createResultCard({
    success,
    title: success ? 'Payment authorized' : 'Payment result received',
    message: value.message || (success
      ? 'The hosted checkout flow returned an authorized payment result.'
      : `CyberSource returned ${status}. Review the technical result below.`),
    payload: value
  });

  ucContainer.setAttribute('aria-busy', 'false');
  setUcState(success ? 'Complete' : status, success ? 'ready' : 'error');
  setStatus(success ? 'Payment completed. The mount area now shows the result.' : 'Payment completed with a result that needs review.', success ? 'success' : 'warning');
  log('Hosted payment flow returned a result and replaced the mount area.');
}

function showMountError(error) {
  const message = error?.message || 'Unable to start Unified Checkout.';
  createResultCard({
    success: false,
    title: 'Unable to start payment',
    message,
    payload: { error: message }
  });
  ucContainer.setAttribute('aria-busy', 'false');
  setUcState('Error', 'error');
  setStatus(message, 'error');
  log(`ERROR: ${message}`);
}

function prepareEmbeddedMount() {
  ucMount.className = 'uc-mount uc-mount-embedded';
  ucMount.replaceChildren();

  const selection = document.createElement('div');
  selection.id = 'uc-payment-selection';
  selection.className = 'uc-payment-selection';
  const screen = document.createElement('div');
  screen.id = 'uc-payment-screen';
  screen.className = 'uc-payment-screen';
  ucMount.append(selection, screen);
}

async function mountUnifiedCheckout() {
  if (ucStarted) return;
  if (!jwt) throw new Error('Capture Context JWT is missing. Return to the builder and create a new session.');
  if (!window.VAS?.UnifiedCheckout) throw new Error('Unified Checkout SDK is unavailable. Check clientLibrary, integrity, certificate trust, and browser console.');

  ucStarted = true;
  ucContainer.setAttribute('aria-busy', 'true');
  setUcState('Loading', 'working');
  setStatus(`Initializing Unified Checkout in ${modeLabel()} mode…`, 'info');
  log(`Checkout page loaded. Starting ${modeLabel()} Unified Checkout automatically.`);

  try {
    const unifiedCheckout = await window.VAS.UnifiedCheckout(jwt);
    log('Unified Checkout client initialized.');

    const checkout = await unifiedCheckout.createCheckout({ autoProcessing: true });
    log('Checkout instance created with auto-processing enabled.');

    let resultPromise;
    if (selectedMode === 'EMBEDDED') {
      prepareEmbeddedMount();
      setStatus('Secure payment methods are ready in the embedded checkout area.', 'success');
      setUcState('Ready', 'ready');
      log('Mounting Embedded payment selection and payment screen.');
      resultPromise = checkout.mount({
        paymentSelection: '#uc-payment-selection',
        paymentScreen: '#uc-payment-screen'
      });
    } else {
      ucMount.className = 'uc-mount';
      ucMount.replaceChildren();
      setStatus('Secure payment methods are ready. Select a method to open the hosted sidebar.', 'success');
      setUcState('Ready', 'ready');
      log('Mounting Sidebar payment method list.');
      resultPromise = checkout.mount('#uc-mount');
    }

    const result = await resultPromise;
    showResult(result);
  } catch (error) {
    console.error(error);
    showMountError(error);
  }
}

function restoreOrderAmount() {
  const amount = sessionStorage.getItem('totalAmount') || '100.00';
  const currency = sessionStorage.getItem('currency') || 'USD';
  document.getElementById('ticketAmount').textContent = `${amount} ${currency}`;
  document.getElementById('totalAmount').textContent = `${amount} ${currency}`;
}

function bootstrap() {
  restoreOrderAmount();
  modeBadge.textContent = modeLabel();

  if (!jwt) {
    showMountError(new Error('No active Capture Context was found. Return to the builder and create a new session.'));
    return;
  }

  // Start as soon as the Checkout page and the Unified Checkout SDK are ready.
  mountUnifiedCheckout();
}

bootstrap();
