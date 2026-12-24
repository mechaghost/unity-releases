import { describe, expect, it } from 'vitest';
import { auditSite, classifyLink, type AuditResponse, type AuditCheckpoint } from '../../src/lib/link-audit';
const origin = 'https://site.test';
const html = (body: string, status = 200, finalUrl = origin): AuditResponse => ({ body, status, finalUrl, contentType: 'text/html' });
describe('link audit', () => {
  it('detects soft 404s even when HTTP succeeds, but does not call a block broken', () => {
    expect(classifyLink(html('', 200, 'https://issuetracker.unity.com/not-found'))).toBe('broken');
    expect(classifyLink(html('<title>Page not found • Unity Docs</title>'))).toBe('broken');
    expect(classifyLink(html('', 429))).toBe('blocked');
    expect(classifyLink(html('', 403))).toBe('blocked');
    expect(classifyLink(html('', 500))).toBe('broken');
  });
  for (const host of ['issuetracker.unity.com', 'issuetracker.unity3d.com']) {
    for (const path of ['/issues/404', '/issues/404/argumentoutofrangeexception-errors-in-the-console-when-removing-items-from-a-scriptableobjects-listview']) {
      it(`accepts real numeric issue 404 without masking errors: ${host}${path}`, () => {
        const url = `https://${host}${path}`;
        const body = '<title>Unity Issue Tracker - ArgumentOutOfRangeException errors</title><h1>ArgumentOutOfRangeException errors</h1><p>Fixed UUM-10786</p>';
        expect(classifyLink(html(body, 200, url))).toBe('reachable');
        expect(classifyLink(html(body, 404, url))).toBe('broken');
        expect(classifyLink(html('', 403, url))).toBe('blocked');
        expect(classifyLink(html('', 429, url))).toBe('blocked');
        expect(classifyLink(html('<title>Unity Issue Tracker - Page not found</title>', 200, url))).toBe('broken');
        expect(classifyLink(html('<p>Application error: a server-side exception</p>', 200, url))).toBe('broken');
      });
    }
  }
  for (const url of ['https://issuetracker.unity.com/404', 'https://issuetracker.unity.com/issues/not-found', 'https://issuetracker.unity.com/issues/404/not-found', 'https://unity.com/issues/404', 'https://issuetracker.unity.com.example.org/issues/404']) {
    it(`still rejects error paths: ${url}`, () => {
      expect(classifyLink(html('', 200, url))).toBe('broken');
    });
  }
  it('crawls query links, detects missing anchors and never recurses into external sites', async () => {
    const calls: string[] = [];
    const responses: Record<string, AuditResponse> = {
      [origin + '/']: html('<a href="/items?page=2#missing">Next</a><a href="https://unity.com/doc">Docs</a>'),
      [origin + '/items?page=2']: html('<main id="main">Page 2</main>', 200, origin + '/items?page=2'),
      'https://unity.com/doc': html('<a href="https://unity.com/more">More</a>', 200, 'https://unity.com/doc')
    };
    const result = await auditSite({ origin, seeds: ['/'], externalLimit: 10, delayMs: 0, fetchPage: async url => { calls.push(url); return responses[url]; } });
    expect(calls).toEqual([origin + '/', origin + '/items?page=2', 'https://unity.com/doc']);
    expect(result.results.some(r => r.url.endsWith('#missing') && r.reason === 'Missing fragment target')).toBe(true);
    expect(result.broken).toBe(1);
  });
  it('stops checking a host after its first block and reports unknown links honestly', async () => {
    const calls: string[] = [];
    const result = await auditSite({ origin, seeds: ['/'], externalLimit: 10, delayMs: 0, fetchPage: async url => {
      calls.push(url);
      return url === origin + '/' ? html('<a href="https://unity.com/a">a</a><a href="https://unity.com/b">b</a>') : html('', 429, url);
    } });
    expect(calls).toHaveLength(2);
    expect(result.broken).toBe(0);
    expect(result.unverified).toBe(2);
    expect(result.complete).toBe(false);
  });
  it('bounds pages and samples external URLs without claiming the remainder passed', async () => {
    const result = await auditSite({ origin, seeds: ['/'], maxPages: 1, externalLimit: 0, delayMs: 0,
      fetchPage: async () => html('<a href="/a">a</a><a href="https://unity.com/a">a</a>') });
    expect(result.results.filter(r => r.result === 'unverified')).toHaveLength(2);
    expect(result.complete).toBe(false);
  });
  it('does not fetch credentials, unsafe schemes, or unapproved external hosts', async () => {
    const calls: string[] = [];
    const result = await auditSite({ origin, seeds: ['/'], externalLimit: 10, delayMs: 0, fetchPage: async url => {
      calls.push(url); return html('<a href="http://127.0.0.1/admin">local</a><a href="https://user:pass@unity.com/">auth</a><a href="javascript:alert(1)">js</a>');
    } });
    expect(calls).toEqual([origin + '/']);
    expect(result.unverified).toBe(1);
  });
  it('keeps network errors visible and identifies unhealthy health payloads', async () => {
    const result = await auditSite({ origin, seeds: ['/api/health', '/failed'], delayMs: 0, fetchPage: async url => {
      if (url.endsWith('/failed')) throw new Error('timeout');
      return { body: '{"status":"stale"}', status: 200, finalUrl: url, contentType: 'application/json' };
    } });
    expect(result.broken).toBe(2);
    expect(result.unverified).toBe(0);
  });
});

describe('audit failure boundaries', () => {
  it('fails incomplete internal checks independently of sampled external links', async () => {
    const { auditExitCode } = await import('../../src/lib/link-audit');
    expect(auditExitCode({ broken: 0, internalComplete: false, complete: false })).toBe(2);
    expect(auditExitCode({ broken: 0, internalComplete: true, complete: false })).toBe(0);
    expect(auditExitCode({ broken: 0, internalComplete: true, complete: false }, true)).toBe(2);
  });
  for (const body of ['{}', '{invalid', '{"packages":[{}]}']) it(`retains evidence for malformed package index: ${body}`, async () => {
    const report = await auditSite({ origin, seeds: ['/api/packages'], delayMs: 0, fetchPage: async url => ({ body, status: 200, contentType: 'application/json', finalUrl: url }) });
    expect(report.broken).toBe(1);
    expect(report.results[0].url).toBe(origin + '/api/packages');
  });
  it('checks later package history pages and uses rendered link policy', async () => {
    const report = await auditSite({ origin, seeds: ['/api/packages/com.unity.test/versions'], delayMs: 0, fetchPage: async url => ({
      status: 200, finalUrl: url, contentType: 'application/json', body: JSON.stringify({ page: url.includes('?page=2') ? 2 : 1, pages: 2,
        versions: [{ changelog: '[Gone](https://unity.com/blog/unity-plugin-for-codex)' }] })
    }) });
    expect(report.results).toHaveLength(2);
    expect(report.broken).toBe(0);
  });
  it('rejects unexpected history shape instead of silently checking no links', async () => {
    const report = await auditSite({ origin, seeds: ['/api/packages/com.unity.test/versions'], delayMs: 0, fetchPage: async url => ({
      status: 200, finalUrl: url, contentType: 'application/json', body: '{"error":"upstream failed"}'
    }) });
    expect(report.broken).toBe(1);
  });
  for (const destination of ['http://127.0.0.1/admin', 'https://unapproved.example/path', 'https://user:pass@unity.com/private']) {
    it(`rejects redirected requests to ${destination}`, async () => {
      const { fetchAuditPage } = await import('../../src/lib/link-audit');
      let calls = 0;
      const fakeFetch = async () => { calls++; return new Response('', { status: 302, headers: { location: destination } }); };
      await expect(fetchAuditPage('https://unity.com/doc', fakeFetch as typeof fetch)).rejects.toThrow(/redirect/i);
      expect(calls).toBe(1);
    });
  }
});

for (const path of ['/api/packages', '/api/packages/com.unity.test/versions']) it(`rejects HTML masquerading as API ${path}`, async () => {
  const report = await auditSite({ origin, seeds: [path], delayMs: 0, fetchPage: async url => html('<main>Temporarily unavailable</main>', 200, url) });
  expect(report.broken).toBe(1);
});
for (const status of [403, 429]) it(`does not pass blocked internal pages (${status})`, async () => {
  const { auditExitCode } = await import('../../src/lib/link-audit');
  const report = await auditSite({ origin, seeds: ['/'], delayMs: 0, fetchPage: async url => html('', status, url) });
  expect(report.internalComplete).toBe(false);
  expect(auditExitCode(report)).toBe(2);
});

it('resumes later pages, retains failures, and checks external links before the crawl finishes', async () => {
  let saved: AuditCheckpoint | undefined;
  const calls: string[] = [];
  const fetchPage = async (url: string) => {
    calls.push(url);
    return html(url === origin + '/' ? '<a href="/a">a</a><a href="/b">b</a><a href="https://unity.com/doc">doc</a>' : '', url.endsWith('/b') ? 500 : 200, url);
  };
  const onCheckpoint = async (s: AuditCheckpoint) => { saved = structuredClone(s); };
  const first = await auditSite({ origin, seeds: ['/'], maxPages: 1, delayMs: 0, fetchPage, onCheckpoint });
  expect(first.internalComplete).toBe(false);
  expect(calls).toEqual([origin + '/', 'https://unity.com/doc']);
  const second = await auditSite({ origin, maxPages: 2, delayMs: 0, fetchPage, onCheckpoint, resume: saved });
  expect(calls).toEqual([origin + '/', 'https://unity.com/doc', origin + '/a', origin + '/b']);
  expect(second).toMatchObject({ crawlComplete: true, broken: 1 });
  expect(saved?.results.filter(r => r.result === 'unverified')).toHaveLength(0);
});

it('stops at a time budget, checkpoints, and preserves cancellation as incomplete', async () => {
  let clock = 0;
  let saved: AuditCheckpoint | undefined;
  const controller = new AbortController();
  const first = await auditSite({ origin, seeds: ['/', '/later'], budgetMs: 100, now: () => clock, delayMs: 0,
    fetchPage: async url => { clock += 100; return html('', 200, url); }, onCheckpoint: async s => { saved = structuredClone(s); } });
  expect(first).toMatchObject({ requestsThisRun: 1, crawlComplete: false });
  expect(saved?.index).toBe(1);
  controller.abort();
  const stopped = await auditSite({ origin, resume: saved, signal: controller.signal });
  expect(stopped).toMatchObject({ interrupted: true, requestsThisRun: 0, crawlComplete: false });
});

it('rotates external samples across completed multi-day crawls', async () => {
  let saved: AuditCheckpoint | undefined;
  const externalCalls = new Set<string>();
  for (let day = 0; day < 4; day++) {
    await auditSite({ origin, seeds: ['/'], maxPages: 1, externalLimit: 2, sampleIndex: day, delayMs: 0,
      resume: saved, onCheckpoint: async s => { saved = structuredClone(s); },
      fetchPage: async url => {
        if (url.startsWith('https://unity.com')) externalCalls.add(url);
        return html(url === origin + '/' ? '<a href="/later">later</a>' + ['a','b','c','d'].map(x => `<a href="https://unity.com/${x}">${x}</a>`).join('') : '', 200, url);
      } });
  }
  expect([...externalCalls].sort()).toEqual(['a','b','c','d'].map(x => 'https://unity.com/' + x));
});


describe('fresh health on resumed slices', () => {
  const healthUrls = ['/api/health', '/api/updates/health'].map(path => origin + path);
  async function checkpointWithHealth(status: string) {
    let saved!: AuditCheckpoint;
    await auditSite({ origin, seeds: ['/old', ...healthUrls, '/next', '/later'], maxPages: 3,
      refreshHealth: true, delayMs: 0, onCheckpoint: async state => { saved = structuredClone(state); },
      fetchPage: async url => healthUrls.includes(url)
        ? { body: JSON.stringify({ status }), status: 200, finalUrl: url, contentType: 'application/json' }
        : html('', 404, url) });
    return saved;
  }
  for (const [before, after] of [['degraded', 'ok'], ['ok', 'degraded']]) {
    it(`${before} to ${after} replaces health without duplicates or lost cursor progress`, async () => {
      const saved = await checkpointWithHealth(before);
      const calls: string[] = [];
      let updated!: AuditCheckpoint;
      const report = await auditSite({ origin, resume: saved, refreshHealth: true, maxPages: 1, delayMs: 0,
        onCheckpoint: async state => { updated = structuredClone(state); },
        fetchPage: async url => {
          calls.push(url);
          return healthUrls.includes(url)
            ? { body: JSON.stringify({ status: after }), status: 200, finalUrl: url, contentType: 'application/json' }
            : html('', 200, url);
        } });
      expect(calls).toEqual([...healthUrls, origin + '/next']);
      expect(report.requestsThisRun).toBe(3);
      expect(updated.queue).toEqual(saved.queue);
      expect(updated.index).toBe(saved.index + 1);
      expect(updated.startedAt).toBe(saved.startedAt);
      expect(updated.sampleIndex).toBe(saved.sampleIndex);
      expect(report.crawlComplete).toBe(false);
      expect(report.results.find(r => r.url === origin + '/old')?.result).toBe('broken');
      expect(report.results.find(r => r.url === origin + '/later')?.result).toBe('unverified');
      for (const url of healthUrls) {
        expect(report.results.filter(r => r.url === url)).toHaveLength(1);
        expect(updated.results.filter(r => r.url === url)).toHaveLength(1);
        expect(report.results.find(r => r.url === url)?.result).toBe(after === 'ok' ? 'reachable' : 'broken');
      }
      expect(report.broken).toBe(after === 'ok' ? 1 : 3);
    });
  }
  for (const mode of ['timeout', 'blocked', 'invalid', 'budget', 'abort']) {
    it(`reports fresh ${mode} instead of cached healthy observations`, async () => {
      const saved = await checkpointWithHealth('ok');
      let clock = 0;
      const controller = new AbortController();
      const calls: string[] = [];
      const report = await auditSite({ origin, resume: saved, refreshHealth: true, maxPages: 0, delayMs: 0,
        now: () => clock, budgetMs: 10, signal: controller.signal,
        fetchPage: async url => {
          calls.push(url);
          if (mode === 'timeout') throw new Error('timeout');
          if (mode === 'budget') clock = 10;
          if (mode === 'abort') { controller.abort(); throw new Error('aborted'); }
          return { body: mode === 'invalid' ? '{' : '{"status":"ok"}', status: mode === 'blocked' ? 403 : 200,
            finalUrl: url, contentType: 'application/json' };
        } });
      expect(report.healthComplete).toBe(!['budget', 'abort'].includes(mode));
      expect(report.requestsThisRun).toBe(calls.length);
      expect(calls).toHaveLength(['budget', 'abort'].includes(mode) ? 1 : 2);
      const health = report.results.filter(r => healthUrls.includes(r.url));
      expect(health).toHaveLength(2);
      if (mode === 'budget') expect(health.map(r => r.result)).toEqual(['reachable', 'unverified']);
      else expect(health.map(r => r.result)).toEqual(Array(2).fill(mode === 'abort' ? 'unverified' : mode === 'blocked' ? 'blocked' : 'broken'));
      expect(report.crawlComplete).toBe(false);
    });
  }
});

describe('scheduled link confirmation', () => {
  const target = 'https://issuetracker.unity.com/api/v1.0/redirects/guid/UUM-159175';
  const options = { origin, seeds: ['/'], delayMs: 0, confirmFailures: true };
  const page = html('<a href="' + target + '">issue</a><a href="/next">next</a>');
  it('retries temporary errors without recording duplicate failures', async () => {
    let attempts = 0;
    const report = await auditSite({ ...options, maxPages: 1, fetchPage: async url => {
      if (url !== target) return page;
      if (++attempts === 1) throw new Error('timeout');
      return html('', attempts === 2 ? 503 : 200, target);
    } });
    expect(report).toMatchObject({ broken: 0, requestsThisRun: 4 });
    expect(report.results.filter(r => r.url === target)).toHaveLength(1);
  });
  it('checks unresolved external links first even outside the next sample', async () => {
    let saved!: AuditCheckpoint;
    const failed = await auditSite({ ...options, maxPages: 1, onCheckpoint: async s => { saved = structuredClone(s); },
      fetchPage: async url => url === target ? html('', 503, url) : page });
    expect(failed).toMatchObject({ broken: 1, requestsThisRun: 4 });
    const recovered = await auditSite({ ...options, resume: saved, externalLimit: 0,
      recheck: failed.results.filter(row => row.result === 'broken'), fetchPage: async url => html('', 200, url) });
    expect(recovered.broken).toBe(0);
    expect(recovered.results.filter(r => r.url === target).map(r => r.result)).toEqual(['reachable']);
  });
  it('defers a late 503 without losing its place or claiming success', async () => {
    const report = await auditSite({ ...options, budgetMs: 1000, maxPages: 1,
      fetchPage: async url => url === target ? html('', 503, url) : page });
    expect(report).toMatchObject({ broken: 0, crawlComplete: false });
    expect(report.results.find(r => r.url === target)?.result).toBe('unverified');
  });
  it('does not retry rate limits or hide a confirmed broken internal link', async () => {
    const report = await auditSite({ ...options, fetchPage: async url => url === target ? html('', 429, url)
      : url === origin + '/' ? page : html('', 404, url) });
    expect(report).toMatchObject({ broken: 1, requestsThisRun: 5 });
  });
});

it('refreshes failed internal pages on resume without growing or losing the queue', async () => {
  let saved!: AuditCheckpoint;
  const onCheckpoint = async (state: AuditCheckpoint) => { saved = structuredClone(state); };
  const options = { origin, delayMs: 0, maxPages: 1, onCheckpoint };
  const failed = await auditSite({ ...options, seeds: ['/bad', '/next'], fetchPage: async url => html('', 500, url) });
  const report = await auditSite({ ...options, resume: saved, recheck: failed.results.filter(r => r.result === 'broken'),
    fetchPage: async url => html('', 200, url) });
  expect(saved.queue).toEqual([origin + '/bad', origin + '/next']);
  expect(saved.index).toBe(1);
  expect(report.broken).toBe(0);
  expect(report.results.filter(r => r.url === origin + '/bad')).toHaveLength(1);
});
