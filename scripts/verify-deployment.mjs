// Verifies a deployed EDP Connect stack end to end.
// Usage:
//   WEB_URL=http://localhost:8080 API_URL=http://localhost:4000 node scripts/verify-deployment.mjs
const webUrl = (process.env.WEB_URL || 'http://localhost:8080').replace(/\/$/, '');
const apiUrl = (process.env.API_URL || 'http://localhost:4000').replace(/\/$/, '');

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
}

async function main() {
  try {
    const home = await fetch(`${webUrl}/`);
    const html = await home.text();
    check('Frontend serves the application', home.status === 200 && html.includes('EDP Connect'), `status ${home.status}`);
    check('Frontend has SPA fallback', (await fetch(`${webUrl}/pricing`)).status === 200);

    const health = await fetch(`${apiUrl}/health`);
    const healthBody = await health.json().catch(() => ({}));
    check('API health', health.status === 200 && healthBody.status === 'ok', `status ${health.status}`);

    const ready = await fetch(`${apiUrl}/ready`);
    const readyBody = await ready.json().catch(() => ({}));
    check('API readiness (database + migrations)', ready.status === 200 && readyBody.status === 'ready', `status ${ready.status}`);

    check('Protected route rejects anonymous users', (await fetch(`${apiUrl}/api/auth/me`)).status === 401);
    check('Passport share rejects unknown tokens', (await fetch(`${apiUrl}/api/public/passport/${'x'.repeat(40)}`)).status === 404);
    const webhookStatus = (await fetch(`${apiUrl}/api/billing/webhook`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ provider: 'check', externalEventId: 'check-1', eventType: 'ping' })
    })).status;
    // 401 = signature rejected; 503 = webhook deliberately not configured. Both fail closed.
    check('Billing webhook rejects unsigned events', webhookStatus === 401 || webhookStatus === 503, `status ${webhookStatus}`);

    const headers = health.headers;
    check('API sets nosniff header', headers.get('x-content-type-options') === 'nosniff');
    check('API sets frame protection', Boolean(headers.get('x-frame-options')));
  } catch (error) {
    check('Deployment reachable', false, error.message);
  }
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll deployment checks passed.');
  process.exit(failures ? 1 : 0);
}

await main();
