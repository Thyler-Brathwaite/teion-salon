import { describe, it, expect } from 'vitest';
import request from 'supertest';
import { buildApp } from '../support/buildApp.js';

// EML-06 (plan 2026-11-27-email-look, R-F): the emails' logo, served by the API itself.
describe('EML-06: the email logo route', () => {
  const app = () => buildApp().app;

  const expectLogoHeaders = (res) => {
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/^image\/png/);
    expect(res.headers['cross-origin-resource-policy']).toBe('cross-origin');
    expect(res.headers['cache-control']).toContain('max-age=604800');
  };

  it('serves the PNG to anyone, with the cross-origin header and a week of cache', async () => {
    const res = await request(app()).get('/email/logo.png').buffer(true);
    expectLogoHeaders(res);
    const body = Buffer.from(res.body);
    expect([...body.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(body.length).toBeLessThan(30 * 1024);
  });

  it('answers HEAD with the same headers', async () => {
    expectLogoHeaders(await request(app()).head('/email/logo.png'));
  });

  it('serves nothing else', async () => {
    expect((await request(app()).get('/email/other.png')).status).toBe(404);
    expect((await request(app()).get('/email/../package.json')).status).toBe(404);
  });
});
