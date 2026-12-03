import { expect, test } from '@playwright/test';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

test.describe('public marketing website', () => {
  test('home page presents the product and sign-in path', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('marketing-home')).toBeVisible();
    await expect(page.getByRole('heading', { name: /Grow SMEs\. Prove it to investors\./ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/app/overview');
  });

  test('pricing page lists subscription plans', async ({ page }) => {
    await page.goto('/pricing');
    await expect(page.getByTestId('pricing-page')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Starter' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Growth' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Institution' })).toBeVisible();
  });

  test('security page documents the P0 controls', async ({ page }) => {
    await page.goto('/security');
    await expect(page.getByTestId('security-page')).toBeVisible();
    await expect(page.getByText('Mandatory MFA')).toBeVisible();
    await expect(page.getByText('Document malware scanning')).toBeVisible();
    await expect(page.getByText('POPIA privacy administration')).toBeVisible();
  });
});

test.describe('isolated investor demonstration', () => {
  test('renders synthetic portfolio without any API calls', async ({ page }) => {
    const apiCalls: string[] = [];
    page.on('request', request => {
      if (request.url().includes('/api/')) apiCalls.push(request.url());
    });
    await page.goto('/investor-demo');
    await expect(page.getByTestId('investor-demo')).toBeVisible();
    await expect(page.getByText('Demonstration environment.')).toBeVisible();
    await expect(page.getByText('Kaya Solar Installations')).toBeVisible();
    expect(apiCalls).toEqual([]);
  });
});

test.describe('shared Growth Passport', () => {
  test('explains when a share link is invalid, expired or revoked', async ({ page }) => {
    await page.route('**/api/public/passport/**', route => route.fulfill({
      status: 404, contentType: 'application/json',
      body: JSON.stringify({ error: 'Share link is invalid, expired or revoked' })
    }));
    await page.goto(`/shared-passport/${'t'.repeat(40)}`);
    await expect(page.getByTestId('shared-passport')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText('not available');
  });

  test('renders only the shared scopes for a valid link', async ({ page }) => {
    await page.route('**/api/public/passport/**', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        businessName: 'Kaya Solar Installations', version: 2, sharedScopes: ['profile'],
        profile: { sector: 'Renewable energy', province: 'Gauteng', summary: 'Rooftop solar for SMEs.', employees: 24 }
      })
    }));
    await page.goto(`/shared-passport/${'t'.repeat(40)}`);
    await expect(page.getByRole('heading', { name: 'Kaya Solar Installations' })).toBeVisible();
    await expect(page.getByText('Rooftop solar for SMEs.')).toBeVisible();
    await expect(page.getByText('Financials')).toHaveCount(0);
  });
});

test.describe('authenticated portal', () => {
  test('anonymous visitors get the secure sign-in screen', async ({ page }) => {
    await page.route('**/api/auth/me', route => route.fulfill({
      status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'Unauthenticated' })
    }));
    await page.goto('/app/overview');
    await expect(page.getByText('Secure account portal')).toBeVisible();
    await expect(page.getByLabel('Email address')).toBeVisible();
    await expect(page.getByLabel('Password')).toBeVisible();
  });

  test('privileged accounts are blocked by the MFA gate until enrolment completes', async ({ page }) => {
    let enrolled = false;
    await page.route('**/api/auth/mfa/enable', async route => {
      enrolled = true;
      await route.fulfill({
        status: 200, contentType: 'application/json',
        body: JSON.stringify({ recoveryCodes: ['code-one', 'code-two', 'code-three', 'code-four', 'code-five', 'code-six', 'code-seven', 'code-eight'] })
      });
    });
    await page.route('**/api/auth/mfa/setup', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ secret: 'JBSWY3DPEHPK3PXP', issuer: 'EDP Connect', account: 'owner@example.com' })
    }));
    await page.route('**/api/auth/mfa/status', route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ enabled: enrolled, available: true })
    }));
    await page.route('**/api/platform-admin/me', route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ isPlatformAdmin: false })
    }));
    await page.route('**/api/auth/me', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        user: { id: '22222222-2222-4222-8222-222222222222', email: 'owner@example.com' },
        memberships: [],
        mfa: enrolled
          ? { required: true, enrolled: true, verified: true, setupRequired: false }
          : { required: true, enrolled: false, verified: true, setupRequired: true }
      })
    }));

    await page.goto('/app/overview');
    await expect(page.getByTestId('mfa-gate')).toBeVisible();
    await expect(page.getByTestId('mfa-setup')).toBeVisible();
    await page.getByTestId('mfa-password').fill('CorrectHorse!234');
    await page.getByRole('button', { name: 'Generate authenticator secret' }).click();
    await expect(page.getByTestId('mfa-secret')).toHaveValue('JBSWY3DPEHPK3PXP');
    await page.getByTestId('mfa-code').fill('123456');
    await page.getByRole('button', { name: 'Enable MFA' }).click();
    await expect(page.getByTestId('mfa-recovery')).toBeVisible();
    await expect(page.getByText('code-one')).toBeVisible();
    await page.getByRole('button', { name: /I have saved my codes/ }).click();
    await expect(page.getByTestId('mfa-gate')).toHaveCount(0);
    await expect(page.getByText('No active organisation. Contact the platform administrator.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
  });

  test('verified owners can open the new enterprise modules', async ({ page }) => {
    await page.route('**/api/platform-admin/me', route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ isPlatformAdmin: false })
    }));
    await page.route('**/api/auth/me', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        user: { id: '22222222-2222-4222-8222-222222222222', email: 'owner@example.com' },
        memberships: [{ id: ORG_ID, name: 'Acme ESD', status: 'active', role: 'owner' }],
        mfa: { required: true, enrolled: true, verified: true, setupRequired: false }
      })
    }));
    await page.route(`**/api/organisations/${ORG_ID}/branding`, route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ id: ORG_ID, name: 'Acme ESD', brand_name: 'Acme ESD', primary_color: '#14532d', accent_color: '#2563eb' })
    }));
    await page.route(`**/api/organisations/${ORG_ID}/overview`, route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({
        role: 'owner',
        metrics: { programmes: '2', enrolled: '5', open_tasks: '3', completed_tasks: '7', sessions: '4', returns: '6', budget_cents: '100000', approved_cents: '50000' }
      })
    }));
    await page.route(`**/api/organisations/${ORG_ID}/documents`, route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ data: [], page: 1, limit: 50 })
    }));
    await page.route('**/api/subscription-plans', route => route.fulfill({
      status: 200, contentType: 'application/json',
      body: JSON.stringify({ data: [{ code: 'growth', name: 'Growth', price_cents: 399900, billing_interval: 'month', features: ['Investor workspaces'] }] })
    }));
    await page.route(`**/api/organisations/${ORG_ID}/subscription`, route => route.fulfill({
      status: 200, contentType: 'application/json', body: 'null'
    }));
    await page.route(`**/api/organisations/${ORG_ID}/invoices`, route => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ data: [] })
    }));

    await page.goto('/app/overview');
    await expect(page.getByRole('navigation', { name: 'Portal pages' })).toBeVisible();
    await page.getByRole('button', { name: 'Documents' }).click();
    await expect(page.getByTestId('documents-panel')).toBeVisible();
    await expect(page.getByTestId('document-upload')).toBeVisible();
    await page.getByRole('button', { name: 'Due-diligence hub' }).click();
    await expect(page.getByTestId('investor-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Billing & branding' }).click();
    await expect(page.getByTestId('billing-panel')).toBeVisible();
    await expect(page.getByText('Growth', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Support' }).click();
    await expect(page.getByTestId('support-panel')).toBeVisible();
  });
});
