import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkboxRuntimeCachingConfig,
  isCacheableClinicApiRequest,
  matchRuntimeCacheRule,
  VAANIGRID_CACHE_NAMES,
  VAANIGRID_MANIFEST_CONFIG,
} from './offlineCachePolicy';

test('Workbox cache policy caches critical read-only clinic GET endpoints with appropriate strategies', () => {
  const stateRule = matchRuntimeCacheRule(
    'https://clinic.example.com/api/state?facilityId=fac-blr-02',
    'GET'
  );
  assert.ok(stateRule);
  assert.equal(stateRule.handler, 'NetworkFirst');
  assert.equal(stateRule.cacheName, VAANIGRID_CACHE_NAMES.clinicState);
  assert.equal(stateRule.networkTimeoutSeconds, 4);

  const searchRule = matchRuntimeCacheRule('/api/patients/search?facilityId=fac-blr-02&q=Deepa', 'GET');
  assert.ok(searchRule);
  assert.equal(searchRule.handler, 'StaleWhileRevalidate');
  assert.equal(searchRule.cacheName, VAANIGRID_CACHE_NAMES.patientSearch);

  const healthRule = matchRuntimeCacheRule('/api/agents/health?facilityId=fac-blr-02', 'GET');
  assert.ok(healthRule);
  assert.equal(healthRule.handler, 'NetworkFirst');

  const fontRule = matchRuntimeCacheRule('https://fonts.gstatic.com/s/plusjakartasans/v8/font.woff2', 'GET');
  assert.ok(fontRule);
  assert.equal(fontRule.handler, 'CacheFirst');
});

test('Workbox safety invariant strictly forbids caching mutating clinical endpoints or non-GET methods', () => {
  assert.equal(isCacheableClinicApiRequest('/api/state?facilityId=fac-blr-02', 'POST'), false);
  assert.equal(isCacheableClinicApiRequest('/api/voice/orchestrate', 'POST'), false);
  assert.equal(isCacheableClinicApiRequest('/api/voice/orchestrate', 'GET'), false);
  assert.equal(isCacheableClinicApiRequest('/api/workflows/wf-123/confirm', 'POST'), false);
  assert.equal(isCacheableClinicApiRequest('/api/approvals/apr-1/decide', 'POST'), false);
  assert.equal(isCacheableClinicApiRequest('/api/clinic-config/fac-blr-02', 'PUT'), false);
  assert.equal(isCacheableClinicApiRequest('/api/voice/session-context', 'DELETE'), false);
  assert.equal(isCacheableClinicApiRequest('/ws/live-voice', 'GET'), false);
});

test('PWA manifest meets Chromium and iOS installability standards', () => {
  assert.equal(VAANIGRID_MANIFEST_CONFIG.id, '/');
  assert.equal(VAANIGRID_MANIFEST_CONFIG.start_url, '/');
  assert.equal(VAANIGRID_MANIFEST_CONFIG.scope, '/');
  assert.equal(VAANIGRID_MANIFEST_CONFIG.display, 'standalone');
  assert.ok(
    VAANIGRID_MANIFEST_CONFIG.short_name.length <= 12,
    'short_name must be <= 12 chars'
  );

  const sizes = new Set(VAANIGRID_MANIFEST_CONFIG.icons.map((i) => i.sizes));
  assert.ok(sizes.has('192x192'));
  assert.ok(sizes.has('512x512'));

  // Maskable and any purposes must be separated
  for (const icon of VAANIGRID_MANIFEST_CONFIG.icons) {
    assert.notEqual(icon.purpose, 'any maskable');
  }
  assert.ok(VAANIGRID_MANIFEST_CONFIG.icons.some((i) => i.purpose === 'maskable'));
  assert.ok(VAANIGRID_MANIFEST_CONFIG.icons.some((i) => i.purpose === 'any'));

  const wbConfig = buildWorkboxRuntimeCachingConfig();
  assert.ok(wbConfig.length >= 5);
  assert.ok(wbConfig.every((entry) => entry.method === 'GET'));
});
