const crypto = require('crypto');

function formatDate() {
  return new Date().toUTCString();
}

function sha256Digest(body) {
  const hash = crypto.createHash('sha256').update(body, 'utf8').digest('base64');
  return `SHA-256=${hash}`;
}

function makeSignature({ method, path, host, merchantId, keyId, sharedSecret, body }) {
  const date = formatDate();
  const digest = sha256Digest(body);
  const requestTarget = `${method.toLowerCase()} ${path}`;

  const signingString = [
    `host: ${host}`,
    `date: ${date}`,
    `(request-target): ${requestTarget}`,
    `digest: ${digest}`,
    `v-c-merchant-id: ${merchantId}`
  ].join('\n');

  const signature = crypto
    .createHmac('sha256', Buffer.from(sharedSecret, 'base64'))
    .update(signingString, 'utf8')
    .digest('base64');

  const signatureHeader = `keyid="${keyId}", algorithm="HmacSHA256", headers="host date (request-target) digest v-c-merchant-id", signature="${signature}"`;

  return { date, digest, signatureHeader, signingString };
}

module.exports = { makeSignature };
