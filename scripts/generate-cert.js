const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const projectRoot = path.resolve(__dirname, '..');
const certsDir = path.join(projectRoot, 'certs');
const caKey = path.join(certsDir, 'uc-local-dev-ca.key');
const caCert = path.join(certsDir, 'uc-local-dev-ca.crt');
const leafKey = path.join(certsDir, 'localhost-key.pem');
const leafCsr = path.join(certsDir, 'localhost.csr');
const leafCert = path.join(certsDir, 'localhost.pem');
const serialFile = path.join(certsDir, 'uc-local-dev-ca.srl');
const configFile = path.join(certsDir, 'localhost-openssl.cnf');

function run(command, args, options = {}) {
  execFileSync(command, args, { stdio: 'inherit', ...options });
}

function commandExists(command) {
  try {
    execFileSync(command, ['version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function writeOpenSslConfig() {
  const content = `[req]\ndistinguished_name = dn\nprompt = no\nreq_extensions = req_ext\n\n[dn]\nC = VN\nST = Ho Chi Minh\nL = Ho Chi Minh\nO = Unified Checkout Local Demo\nCN = localhost\n\n[req_ext]\nsubjectAltName = @alt_names\n\n[server_ext]\nauthorityKeyIdentifier = keyid,issuer\nbasicConstraints = critical,CA:FALSE\nkeyUsage = critical,digitalSignature,keyEncipherment\nextendedKeyUsage = serverAuth\nsubjectAltName = @alt_names\n\n[alt_names]\nDNS.1 = localhost\nIP.1 = 127.0.0.1\nIP.2 = ::1\n`;
  fs.writeFileSync(configFile, content, 'utf8');
}

function importCaIntoWindowsTrustStore() {
  if (process.platform !== 'win32') return;

  try {
    console.log('\n[cert] Importing local CA into Current User Trusted Root Certification Authorities…');
    run('certutil', ['-user', '-addstore', 'Root', caCert]);
  } catch (error) {
    console.warn('\n[cert] Certificate was generated, but Windows did not import the local CA automatically.');
    console.warn(`[cert] Run this manually in PowerShell: certutil -user -addstore Root "${caCert}"`);
  }
}

if (!commandExists('openssl')) {
  console.error('[cert] OpenSSL was not found on PATH. Check: openssl version');
  process.exit(1);
}

fs.mkdirSync(certsDir, { recursive: true });
writeOpenSslConfig();

try {
  if (!fs.existsSync(caKey) || !fs.existsSync(caCert)) {
    console.log('[cert] Creating a local development certificate authority…');
    run('openssl', ['genrsa', '-out', caKey, '4096']);
    run('openssl', [
      'req', '-x509', '-new', '-nodes', '-key', caKey,
      '-sha256', '-days', '825', '-out', caCert,
      '-subj', '/C=VN/ST=Ho Chi Minh/L=Ho Chi Minh/O=Unified Checkout Local Demo/CN=UC Local Development CA'
    ]);
  } else {
    console.log('[cert] Reusing existing local development certificate authority.');
  }

  console.log('[cert] Creating localhost certificate with SAN for localhost, 127.0.0.1 and ::1…');
  for (const file of [leafKey, leafCsr, leafCert, serialFile]) {
    if (fs.existsSync(file)) fs.rmSync(file, { force: true });
  }

  run('openssl', ['genrsa', '-out', leafKey, '2048']);
  run('openssl', ['req', '-new', '-key', leafKey, '-out', leafCsr, '-config', configFile]);
  run('openssl', [
    'x509', '-req', '-in', leafCsr,
    '-CA', caCert, '-CAkey', caKey, '-CAcreateserial',
    '-out', leafCert, '-days', '825', '-sha256',
    '-extfile', configFile, '-extensions', 'server_ext'
  ]);
  run('openssl', ['verify', '-CAfile', caCert, leafCert]);
  importCaIntoWindowsTrustStore();

  console.log('\n[cert] HTTPS certificate is ready.');
  console.log(`[cert] Leaf certificate: ${leafCert}`);
  console.log('[cert] Restart the browser completely if it was already open before the local CA was imported.');
} catch (error) {
  console.error('\n[cert] Failed to create the local HTTPS certificate.');
  console.error(error.message);
  process.exit(1);
}
