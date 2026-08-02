import { stat } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe('fluxo principal da oficina', () => {
  test('health check confirma API e banco com correlação', async ({ request }) => {
    const response = await request.get('/api/health', {
      headers: { 'x-request-id': 'playwright-trace-1234' },
    });

    expect(response.status()).toBe(200);
    expect(response.headers()['x-request-id']).toBe('playwright-trace-1234');
    await expect(response.json()).resolves.toMatchObject({
      status: 'ok',
      checks: {
        database: {
          status: 'ok',
        },
      },
    });
  });

  test('PWA possui manifest, service worker e shell offline sem armazenar a API', async ({
    page,
    context,
  }) => {
    await page.goto('/');

    const manifest = (await page.evaluate(async () => {
      const response = await fetch('/manifest.webmanifest');
      return response.json();
    })) as {
      name: string;
      display: string;
      start_url: string;
      icons: Array<{ sizes: string; purpose?: string }>;
    };
    expect(manifest).toMatchObject({
      name: 'OFICINA — Gestão de oficina mecânica',
      display: 'standalone',
      start_url: '/',
    });
    expect(manifest.icons).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sizes: '192x192' }),
        expect.objectContaining({ sizes: '512x512', purpose: 'maskable' }),
      ])
    );

    await page.evaluate(async () => {
      await navigator.serviceWorker.ready;
      if (!navigator.serviceWorker.controller) {
        await new Promise<void>((resolve) => {
          navigator.serviceWorker.addEventListener('controllerchange', () => resolve(), {
            once: true,
          });
        });
      }
    });

    const cachedUrls = await page.evaluate(async () => {
      const urls: string[] = [];
      for (const cacheName of await caches.keys()) {
        for (const request of await (await caches.open(cacheName)).keys()) {
          urls.push(request.url);
        }
      }
      return urls;
    });
    expect(cachedUrls.some((url) => url.includes('/api/'))).toBe(false);

    await context.setOffline(true);
    try {
      await page.reload();
      await expect(page.getByRole('heading', { name: 'OFICINA' })).toBeVisible();
    } finally {
      await context.setOffline(false);
    }
  });

  test('exibe erro de autenticação sem revelar se o usuário existe', async ({ page }) => {
    await page.goto('/');

    await page.getByLabel('Email').fill('demo@oficina.local');
    await page.getByRole('textbox', { name: 'Senha', exact: true }).fill('senha-incorreta');
    await page.getByRole('button', { name: 'Entrar', exact: true }).last().click();

    await expect(page.getByText('Credenciais inválidas')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'OFICINA' })).toBeVisible();
  });

  test('login → cliente → veículo → ordem → status → PDF', async ({ page }) => {
    test.setTimeout(90_000);

    const suffix = `${Date.now()}`.slice(-6);
    const customerName = `Cliente E2E ${suffix}`;
    const customerEmail = `cliente.e2e.${suffix}@example.com`;
    const plate = `TST1A${suffix.slice(-2)}`;
    const serviceDescription = `Diagnóstico automatizado E2E ${suffix}`;
    const pdfChunkRequests: string[] = [];

    page.on('request', (request) => {
      if (/OrdemPdf-[^/]+\.js/.test(request.url())) {
        pdfChunkRequests.push(request.url());
      }
    });

    await page.goto('/');
    await page.getByLabel('Email').fill('demo@oficina.local');
    await page.getByRole('textbox', { name: 'Senha', exact: true }).fill('OficinaDemo@2026');
    await page.getByRole('button', { name: 'Entrar', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    const authCookies = await page.context().cookies();
    expect(
      authCookies.find((cookie) => cookie.name.endsWith('oficina_session'))?.httpOnly
    ).toBe(true);
    expect(
      authCookies.find((cookie) => cookie.name.endsWith('oficina_csrf'))?.httpOnly
    ).toBe(false);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('oficina:token')))
      .toBeNull();

    await page.getByRole('button', { name: 'Clientes', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Clientes' })).toBeVisible();
    await page.getByRole('button', { name: 'Novo cliente' }).click();

    const customerDialog = page.getByRole('dialog', { name: 'Cadastrar novo cliente' });
    await customerDialog.getByLabel('Nome completo').fill(customerName);
    await customerDialog.getByLabel('Telefone').fill('(77) 99999-8877');
    await customerDialog.getByLabel('Email').fill(customerEmail);
    await customerDialog.getByRole('button', { name: 'Cadastrar' }).click();

    await expect(page.getByRole('cell', { name: customerName, exact: true })).toBeVisible();
    await expect(
      page.getByText(`Cliente ${customerName} cadastrado!`, { exact: true })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Veículos', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Veículos' })).toBeVisible();
    await page.getByRole('button', { name: 'Novo veículo' }).click();

    const vehicleDialog = page.getByRole('dialog', { name: 'Cadastrar novo veículo' });
    await vehicleDialog.getByLabel('Cliente').selectOption({ label: customerName });
    await vehicleDialog.getByLabel('Tipo').selectOption('Sedan');
    await vehicleDialog.getByLabel('Placa').fill(plate);
    await vehicleDialog.getByLabel('Marca').fill('Toyota');
    await vehicleDialog.getByLabel('Modelo').fill('Corolla E2E');
    await vehicleDialog.getByRole('button', { name: 'Cadastrar' }).click();

    await expect(page.locator('article').filter({ hasText: plate })).toBeVisible();
    await expect(page.getByText(`Veículo ${plate} cadastrado!`, { exact: true })).toBeVisible();

    await page.getByRole('button', { name: 'Ordens de Serviço', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Ordens de Serviço' })).toBeVisible();
    await expect.poll(() => pdfChunkRequests.length).toBe(0);
    await page.getByRole('button', { name: 'Nova ordem' }).click();

    const orderDialog = page.getByRole('dialog', { name: 'Nova ordem de serviço' });
    const vehicleOption = orderDialog
      .getByLabel('Veículo')
      .locator('option')
      .filter({ hasText: plate });
    const vehicleId = await vehicleOption.getAttribute('value');
    expect(vehicleId).toBeTruthy();
    await orderDialog.getByLabel('Veículo').selectOption(vehicleId!);
    await orderDialog.getByLabel('Descrição do serviço').fill(serviceDescription);
    await orderDialog.getByLabel('Valor (R$)').fill('399.90');
    await orderDialog.getByRole('button', { name: 'Criar OS' }).click();

    const orderCard = page.locator('article').filter({ hasText: serviceDescription });
    await expect(orderCard).toBeVisible();
    await expect(page.getByText('Ordem de serviço criada!')).toBeVisible();

    const statusSelect = orderCard.getByLabel('Status:');
    await statusSelect.selectOption('Em Andamento');
    await expect(statusSelect).toHaveValue('Em Andamento');
    await expect(page.getByText('Status atualizado para "Em Andamento"')).toBeVisible();

    await orderCard.getByRole('button', { name: 'Preparar PDF da ordem de serviço' }).click();
    const downloadLink = orderCard.getByText('Baixar PDF', { exact: true });
    await expect(downloadLink).toBeVisible({ timeout: 30_000 });
    await expect.poll(() => pdfChunkRequests.length).toBeGreaterThan(0);

    const downloadPromise = page.waitForEvent('download');
    await downloadLink.click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^OS-.+\.pdf$/);

    const downloadPath = await download.path();
    expect(downloadPath).toBeTruthy();
    expect((await stat(downloadPath!)).size).toBeGreaterThan(1_000);

    await page.getByRole('button', { name: 'Sair', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'OFICINA' })).toBeVisible();
    await expect
      .poll(async () =>
        (await page.context().cookies()).some((cookie) =>
          cookie.name.endsWith('oficina_session') ||
          cookie.name.endsWith('oficina_csrf')
        )
      )
      .toBe(false);
  });

  test('proprietário convida mecânico e a interface respeita o papel', async ({
    page,
    browser,
  }) => {
    const suffix = `${Date.now()}`.slice(-7);
    const memberEmail = `mecanico.e2e.${suffix}@example.com`;

    await page.goto('/');
    await page.getByLabel('Email').fill('demo@oficina.local');
    await page.getByRole('textbox', { name: 'Senha', exact: true }).fill('OficinaDemo@2026');
    await page.getByRole('button', { name: 'Entrar', exact: true }).last().click();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();

    await page.getByRole('button', { name: 'Equipe', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Equipe e oficina' })).toBeVisible();
    await page.getByLabel('Email').fill(memberEmail);
    await page.getByLabel('Papel', { exact: true }).selectOption('MECHANIC');
    await page.getByRole('button', { name: 'Criar convite' }).click();
    const inviteUrl = await page.getByLabel('Link do convite').inputValue();
    expect(inviteUrl).toContain('invite=');

    const memberContext = await browser.newContext();
    const memberPage = await memberContext.newPage();
    try {
      await memberPage.goto(inviteUrl);
      await memberPage.getByRole('button', { name: 'Criar conta', exact: true }).click();
      await memberPage.getByLabel('Nome').fill('Mecânico E2E');
      await memberPage.getByLabel('Email').fill(memberEmail);
      await memberPage.getByRole('textbox', { name: 'Senha', exact: true }).fill(
        'senha-segura-123'
      );
      await memberPage.getByRole('button', { name: 'Criar conta', exact: true }).last().click();

      await expect(memberPage.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
      await expect(memberPage.getByLabel('Oficina ativa')).toHaveValue(
        'seed-organization-demo'
      );
      await expect(
        memberPage.getByRole('button', { name: 'Equipe', exact: true })
      ).toHaveCount(0);

      await memberPage.getByRole('button', { name: 'Clientes', exact: true }).click();
      await expect(memberPage.getByRole('heading', { name: 'Clientes' })).toBeVisible();
      await expect(
        memberPage.getByRole('button', { name: 'Novo cliente', exact: true })
      ).toHaveCount(0);
      await expect(
        memberPage.getByRole('cell', { name: 'Ana Souza', exact: true })
      ).toBeVisible();
    } finally {
      await memberContext.close();
    }

    await page.reload();
    await expect(page.getByText(memberEmail, { exact: true })).toBeVisible();
    await expect(page.getByLabel('Papel de Mecânico E2E')).toHaveValue('MECHANIC');
  });

  test('bloqueia força bruta e retorna headers de rate limit', async ({ request }) => {
    const headers = {
      'content-type': 'application/json',
      'x-forwarded-for': '198.51.100.60',
    };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request.post('/api/auth/login', {
        headers,
        data: {
          email: 'demo@oficina.local',
          password: 'senha-incorreta',
        },
      });
      expect(response.status()).toBe(401);
    }

    const blocked = await request.post('/api/auth/login', {
      headers,
      data: {
        email: 'demo@oficina.local',
        password: 'senha-incorreta',
      },
    });
    expect(blocked.status()).toBe(429);
    expect(blocked.headers()['ratelimit-limit']).toBe('5');
    expect(blocked.headers()['ratelimit-remaining']).toBe('0');
    expect(blocked.headers()['retry-after']).toBeTruthy();
    await expect(blocked.json()).resolves.toMatchObject({
      error: { code: 'RATE_LIMITED' },
    });
  });
});
