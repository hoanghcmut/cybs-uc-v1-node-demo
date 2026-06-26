const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const certsDir = path.join(__dirname, '..', 'certs');
const ca = path.join(certsDir, 'uc-local-dev-ca.crt');
const cert = path.join(certsDir, 'localhost.pem');

if (!fs.existsSync(ca) || !fs.existsSync(cert)) {
  console.error('Certificate files are missing. Run: npm run cert');
  process.exit(1);
}

try {
  execFileSync('openssl', ['verify', '-CAfile', ca, cert], { stdio: 'inherit' });
  execFileSync('openssl', ['x509', '-in', cert, '-noout', '-subject', '-issuer', '-dates', '-ext', 'subjectAltName'], { stdio: 'inherit' });
} catch (error) {
  process.exit(1);
}
