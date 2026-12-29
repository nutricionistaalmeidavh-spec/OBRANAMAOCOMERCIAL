import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')) as {
  assets: { run_worker_first?: string[]; not_found_handling?: string };
};

function invokesWorker(path: string): boolean {
  const patterns = config.assets.run_worker_first || [];
  return patterns.some(pattern => pattern.endsWith('*')
    ? path.startsWith(pattern.slice(0, -1))
    : path === pattern);
}

describe('production Worker asset routing regression', () => {
  it('sends all auth and license APIs to the Worker before SPA assets', () => {
    expect(config.assets.not_found_handling).toBe('single-page-application');
    expect(config.assets.run_worker_first).toContain('/api/*');
    expect(config.assets.run_worker_first).toContain('/devkits*');
    expect(config.assets.run_worker_first).toContain('/devkitools*');
    expect(config.assets.run_worker_first).not.toContain('/devkits/catalogo');
    expect(config.assets.run_worker_first).not.toContain('/devkits/catalogo/*');
    for (const path of [
      '/api/auth/config',
      '/api/auth/google-credential',
      '/api/auth/start',
      '/api/auth/callback',
      '/api/auth/me',
      '/api/bootstrap',
      '/api/health',
      '/api/license-center',
      '/api/internal/artisys/license-center',
    ]) {
      expect(invokesWorker(path), path).toBe(true);
    }
  });

  it('keeps private assets asset-first and adds Worker only for nine live SEO pages', () => {
    for (const path of ['/', '/index.html', '/sistema.html', '/sistemas/marketplace-collection.js','/oficina/style.css','/sistemas/agente-vendas-telas/conversa.webp']) {
      expect(invokesWorker(path), path).toBe(false);
    }
    for (const path of [
      '/sistemas/','/sistemas/pdv-artisys/','/sistemas/pdv-nexus','/sistemas/pdv-nexus/','/sistemas/negocios','/sistemas/negocios/','/sistemas/obra-na-mao/','/sistemas/pdv-frota-rastreio/',
      '/sistemas/artisys-finance/','/sistemas/nutriway/','/sistemas/clinica/','/sistemas/nutridesk','/sistemas/nutridesk/','/wppprospector','/wppprospector/','/agente-vendas','/agente-vendas/','/sistemas/agente-vendas/','/oficina/',
      '/gest%C3%A3oholerites/','/devkits/catalogo', '/devkits/catalogo/kits.json'
    ]) {
      expect(invokesWorker(path), path).toBe(true);
    }
  });
});
