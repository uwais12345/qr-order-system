// Local Docker test only. Never included in the production image.
const fs = require('node:fs');
const originalFetch = globalThis.fetch;
globalThis.fetch = async (input, options) => {
  if (String(input) === 'https://api.resend.com/emails') {
    const message = JSON.parse(options.body);
    if (message.to?.[0] !== 'qa-reset@example.com') throw Error('Unexpected test recipient');
    fs.writeFileSync('/tmp/qa-reset-message.json', JSON.stringify(message), { mode: 0o600 });
    return new Response(JSON.stringify({ id: 'local-test-message' }), { status: 200 });
  }
  return originalFetch(input, options);
};
