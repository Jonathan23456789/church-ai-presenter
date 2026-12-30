import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import {
  extractUrlsFromText,
  filterMediaItems,
  sanitizeExternalHttpUrlForBrowser,
  selectViewerForMediaItem,
  validateMediaUploadCandidate,
} from '../src/shared/mediaUtils';
import {
  createSlidingWindowRateLimiter,
  isIpPrivateOrReserved,
  redactUrlForLogging,
  validateAndResolveSafeUrl,
} from '../server/mediaImport/safeNetwork';
import {
  computeFileSha256,
  extractDocxPreviewText,
  inspectBinaryFileHeader,
  scanFileWithAvailableAntivirus,
} from '../server/mediaImport/fileSecurity';
import { listProviderCapabilities, resolveProviderForUrl } from '../server/mediaImport/registry';
import { deleteMediaItem, ingestUploadedMediaFile } from '../server/mediaService';
import type { MediaItem } from '../src/shared/types';

const BASE_URL = 'http://127.0.0.1:3000';

const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64'
);

function buildTinyDocxBuffer(paragraphText: string): Buffer {
  const zip = new AdmZip();
  zip.addFile(
    '[Content_Types].xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
        <Default Extension="xml" ContentType="application/xml"/>
        <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
        <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
      </Types>`
    )
  );
  zip.addFile(
    '_rels/.rels',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
      </Relationships>`
    )
  );
  zip.addFile(
    'word/document.xml',
    Buffer.from(
      `<?xml version="1.0" encoding="UTF-8"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>${paragraphText}</w:t></w:r></w:p>
        </w:body>
      </w:document>`
    )
  );
  return zip.toBuffer();
}

test('extractUrlsFromText splits, trims, and deduplicates multiple URLs', () => {
  const raw = `
    https://www.youtube.com/watch?v=dQw4w9WgXcQ
    https://vimeo.com/76979871
    https://www.youtube.com/watch?v=dQw4w9WgXcQ
    not-a-url
  `;
  const urls = extractUrlsFromText(raw);
  assert.deepEqual(urls, [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    'https://vimeo.com/76979871',
  ]);
  assert.deepEqual(extractUrlsFromText('invalid-single-token'), ['invalid-single-token']);
});

test('sanitizeExternalHttpUrlForBrowser allows only http/https schemes', () => {
  assert.equal(sanitizeExternalHttpUrlForBrowser('https://www.youtube-nocookie.com/embed/abc'), 'https://www.youtube-nocookie.com/embed/abc');
  assert.equal(sanitizeExternalHttpUrlForBrowser('http://example.com/a.mp4'), 'http://example.com/a.mp4');
  assert.equal(sanitizeExternalHttpUrlForBrowser('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalHttpUrlForBrowser('data:text/html,<script>alert(1)</script>'), null);
  assert.equal(sanitizeExternalHttpUrlForBrowser('file:///etc/passwd'), null);
  assert.equal(sanitizeExternalHttpUrlForBrowser(''), null);
});

test('provider registry resolves all 8 modular adapters accurately', () => {
  assert.equal(resolveProviderForUrl(new URL('https://www.youtube.com/watch?v=dQw4w9WgXcQ')).id, 'youtube');
  assert.equal(resolveProviderForUrl(new URL('https://youtu.be/dQw4w9WgXcQ')).id, 'youtube');
  assert.equal(resolveProviderForUrl(new URL('https://vimeo.com/76979871')).id, 'vimeo');
  assert.equal(resolveProviderForUrl(new URL('https://www.facebook.com/watch/?v=1234567890')).id, 'facebook');
  assert.equal(resolveProviderForUrl(new URL('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit')).id, 'google_slides');
  assert.equal(resolveProviderForUrl(new URL('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view')).id, 'google_drive');
  assert.equal(resolveProviderForUrl(new URL('https://www.dropbox.com/s/abc123/sermon.pdf?dl=0')).id, 'dropbox');
  assert.equal(resolveProviderForUrl(new URL('https://1drv.ms/b/s!AbCdEfGh')).id, 'onedrive');
  assert.equal(resolveProviderForUrl(new URL('https://example.org/assets/banner.png')).id, 'direct');

  const caps = listProviderCapabilities();
  assert.equal(caps.length, 8);
  const yt = caps.find((c) => c.id === 'youtube');
  assert.equal(yt?.supportsDownload, false);
  assert.equal(yt?.supportsEmbed, true);
});

test('SSRF protection blocks private IPs, metadata endpoints, embedded creds, non-standard ports, and bad schemes', async () => {
  assert.equal(isIpPrivateOrReserved('127.0.0.1'), true);
  assert.equal(isIpPrivateOrReserved('10.0.0.1'), true);
  assert.equal(isIpPrivateOrReserved('172.16.0.5'), true);
  assert.equal(isIpPrivateOrReserved('192.168.1.10'), true);
  assert.equal(isIpPrivateOrReserved('169.254.169.254'), true);
  assert.equal(isIpPrivateOrReserved('::1'), true);
  assert.equal(isIpPrivateOrReserved('::ffff:127.0.0.1'), true);
  assert.equal(isIpPrivateOrReserved('8.8.8.8'), false);

  const blocked = [
    'http://127.0.0.1/secret',
    'http://localhost:3000/api/media',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.5/internal',
    'http://[::1]/loopback',
    'file:///etc/passwd',
    'ftp://example.com/file.mp4',
    'https://user:pass@example.com/video.mp4',
    'https://example.com:8080/video.mp4',
  ];

  for (const url of blocked) {
    await assert.rejects(
      () => validateAndResolveSafeUrl(url),
      (err: any) => err?.code === 'SSRF_BLOCKED' || err?.code === 'INVALID_URL',
      `Expected ${url} to be blocked`
    );
  }
});

test('redactUrlForLogging strips sensitive query parameters', () => {
  const redacted = redactUrlForLogging(
    'https://example.com/file.pdf?access_token=SECRET123&sig=ABCDEF&ok=1'
  );
  assert.equal(redacted.includes('SECRET123'), false);
  assert.equal(redacted.includes('ABCDEF'), false);
  assert.equal(redacted.includes('ok=1'), true);
});

test('sliding window rate limiter enforces request caps accurately', () => {
  const limiter = createSlidingWindowRateLimiter({ windowMs: 1000, maxRequests: 2 });
  assert.equal(limiter('client-a').allowed, true);
  assert.equal(limiter('client-a').allowed, true);
  const third = limiter('client-a');
  assert.equal(third.allowed, false);
  assert.ok(third.retryAfterSec >= 1);
  // Separate client unaffected
  assert.equal(limiter('client-b').allowed, true);
});

test('binary magic-byte inspector accepts safe formats and rejects executables & HTML walls', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-media-sec-'));
  try {
    const pngPath = path.join(tmp, 'pixel.png');
    fs.writeFileSync(pngPath, TINY_PNG);
    const pngCheck = inspectBinaryFileHeader(pngPath);
    assert.equal(pngCheck.valid, true);
    assert.equal(pngCheck.detectedExt, '.png');

    const pePath = path.join(tmp, 'fake.png');
    fs.writeFileSync(pePath, Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]));
    const peCheck = inspectBinaryFileHeader(pePath);
    assert.equal(peCheck.valid, false);
    assert.equal(peCheck.rejectedExecutable, true);

    const elfPath = path.join(tmp, 'elf.mp4');
    fs.writeFileSync(elfPath, Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]));
    const elfCheck = inspectBinaryFileHeader(elfPath);
    assert.equal(elfCheck.valid, false);
    assert.equal(elfCheck.rejectedExecutable, true);

    const shPath = path.join(tmp, 'script.pdf');
    fs.writeFileSync(shPath, Buffer.from('#!/bin/sh\necho bad\n'));
    const shCheck = inspectBinaryFileHeader(shPath);
    assert.equal(shCheck.valid, false);
    assert.equal(shCheck.rejectedExecutable, true);

    const htmlPath = path.join(tmp, 'login.pdf');
    fs.writeFileSync(htmlPath, Buffer.from('<!DOCTYPE html><html><body>Sign in</body></html>'));
    const htmlCheck = inspectBinaryFileHeader(htmlPath);
    assert.equal(htmlCheck.valid, false);
    assert.equal(htmlCheck.isHtmlPage, true);

    const docxPath = path.join(tmp, 'bulletin.docx');
    fs.writeFileSync(docxPath, buildTinyDocxBuffer('Sunday Worship Order — السلام عليكم'));
    const docxCheck = inspectBinaryFileHeader(docxPath);
    assert.equal(docxCheck.valid, true);
    const previewText = extractDocxPreviewText(docxPath);
    assert.ok(previewText.includes('Sunday Worship Order'));
    assert.ok(previewText.includes('السلام عليكم'));

    const hash = await computeFileSha256(docxPath);
    assert.equal(hash.length, 64);

    // Verify antivirus probe returns honest status without crashing
    const av = await scanFileWithAvailableAntivirus(pngPath);
    assert.ok(['unavailable', 'clean', 'infected'].includes(av.status));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('selectViewerForMediaItem selects appropriate viewer for all 9 kinds', () => {
  assert.equal(selectViewerForMediaItem({ media_type: 'video', storage_status: 'local', embed_url: '' }), 'video');
  assert.equal(selectViewerForMediaItem({ media_type: 'video', storage_status: 'external_embed', embed_url: 'https://www.youtube-nocookie.com/embed/123' }), 'embed_video');
  assert.equal(selectViewerForMediaItem({ media_type: 'presentation', storage_status: 'external_embed', embed_url: 'https://docs.google.com/presentation/d/abc/embed' }), 'embed_presentation');
  assert.equal(selectViewerForMediaItem({ media_type: 'image', storage_status: 'local', embed_url: '' }), 'image');
  assert.equal(selectViewerForMediaItem({ media_type: 'presentation', storage_status: 'local', embed_url: '' }), 'pptx');
  assert.equal(selectViewerForMediaItem({ media_type: 'pdf', storage_status: 'local', embed_url: '' }), 'pdf');
  assert.equal(selectViewerForMediaItem({ media_type: 'document', storage_status: 'local', embed_url: '' }), 'document');
  assert.equal(selectViewerForMediaItem({ media_type: 'audio', storage_status: 'local', embed_url: '' }), 'audio');
  assert.equal(selectViewerForMediaItem({ media_type: 'video', storage_status: 'external_link', embed_url: '' }), 'fallback');
});

test('DOCX upload validation, ingestion, text preview, and cleanup work end-to-end', async () => {
  const valid = validateMediaUploadCandidate({
    filename: 'Sunday_Bulletin.docx',
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    sizeBytes: 2048,
  });
  assert.equal(valid.ok, true);
  if (valid.ok) assert.equal(valid.mediaType, 'document');

  const docxBuf = buildTinyDocxBuffer('Easter Liturgy Schedule 2026');
  const tmpFile = path.join(os.tmpdir(), `churchly-test-${Date.now()}.docx`);
  fs.writeFileSync(tmpFile, docxBuf);
  let createdId: number | null = null;
  try {
    const item = await ingestUploadedMediaFile({
      tempFilePath: tmpFile,
      originalFilename: 'Easter_Liturgy.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      sizeBytes: docxBuf.length,
      category: 'TestDocs',
    });
    createdId = item.id;
    assert.equal(item.media_type, 'document');
    assert.equal(item.storage_status, 'local');
    assert.ok(item.content_hash && item.content_hash.length === 64);
    assert.ok(item.source_metadata?.docxPreviewText?.includes('Easter Liturgy Schedule 2026'));

    const filtered = filterMediaItems([item as MediaItem], { mediaType: 'document', q: 'Easter' });
    assert.equal(filtered.length, 1);
  } finally {
    if (createdId !== null) deleteMediaItem(createdId);
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});

test('Live HTTP API: providers, SSRF blocking, YouTube & Google Slides embed import, duplicate check, projection, clean delete', async () => {
  const sessRes = await fetch(`${BASE_URL}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(sessRes.status, 200);
  const cookie = (sessRes.headers.getSetCookie?.() || [])[0]?.split(';')[0] || '';
  const { csrfToken } = (await sessRes.json()) as { csrfToken: string };
  const authHeaders = { Cookie: cookie, 'x-studio-csrf': csrfToken };
  const jsonHeaders = { ...authHeaders, 'Content-Type': 'application/json' };

  try {
    // 1. Capabilities endpoint
    const provRes = await fetch(`${BASE_URL}/api/media/providers`);
    assert.equal(provRes.status, 200);
    const providers = await provRes.json();
    assert.equal(Array.isArray(providers), true);
    assert.equal(providers.length, 8);

    // 2. SSRF block over HTTP
    const ssrfRes = await fetch(`${BASE_URL}/api/media/import/analyze`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ url: 'http://169.254.169.254/latest/meta-data/' }),
    });
    assert.equal(ssrfRes.status, 400);
    const ssrfData = await ssrfRes.json();
    assert.equal(ssrfData.ok, false);
    assert.equal(ssrfData.errorCode, 'SSRF_BLOCKED');

    // 3. Invalid URL block
    const badRes = await fetch(`${BASE_URL}/api/media/import/analyze`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({ url: 'javascript:alert(1)' }),
    });
    assert.equal(badRes.status, 400);

    // 4. Import YouTube authorized embed (works even offline without oEmbed response)
    const ytUrl = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    const gsUrl = 'https://docs.google.com/presentation/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit';

    const createdMediaIds: number[] = [];
    const createdJobIds: string[] = [];

    try {
      const execYt = await fetch(`${BASE_URL}/api/media/import/execute`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          url: ytUrl,
          customTitle: '__TEST_YT_EMBED__',
          category: 'TestImport',
          tags: ['test-embed'],
        }),
      });
      const ytPayload = await execYt.json();
      assert.ok(execYt.status === 200 || execYt.status === 201, `Unexpected YT status ${execYt.status}: ${JSON.stringify(ytPayload)}`);
      assert.ok(ytPayload.item?.id);
      assert.ok(ytPayload.job?.id);
      createdMediaIds.push(ytPayload.item.id);
      createdJobIds.push(ytPayload.job.id);
      assert.equal(ytPayload.item.provider, 'youtube');
      assert.equal(ytPayload.item.storage_status, 'external_embed');
      assert.ok(ytPayload.item.embed_url?.includes('youtube-nocookie.com/embed/aqz-KE-bpKQ'));
      assert.equal(ytPayload.item.stream_url, '');
      assert.equal(ytPayload.item.download_url, '');

      // 5. Duplicate detection
      const dupRes = await fetch(`${BASE_URL}/api/media/import/execute`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ url: ytUrl, customTitle: '__TEST_YT_DUP__' }),
      });
      const dupPayload = await dupRes.json();
      assert.equal(dupRes.status, 200);
      assert.equal(dupPayload.duplicate, true);
      assert.equal(dupPayload.item.id, ytPayload.item.id);
      if (dupPayload.job?.id) createdJobIds.push(dupPayload.job.id);

      // 6. Stream / download return clean 400 for external embeds
      const streamRes = await fetch(`${BASE_URL}/api/media/${ytPayload.item.id}/stream`);
      assert.equal(streamRes.status, 400);
      const dlRes = await fetch(`${BASE_URL}/api/media/${ytPayload.item.id}/download`);
      assert.equal(dlRes.status, 400);

      // 7. Filter by storageStatus=external_embed
      const filterRes = await fetch(`${BASE_URL}/api/media?storageStatus=external_embed&provider=youtube`);
      assert.equal(filterRes.status, 200);
      const filteredList = await filterRes.json();
      const listArr = Array.isArray(filteredList) ? filteredList : filteredList.items || [];
      assert.ok(listArr.some((i: MediaItem) => i.id === ytPayload.item.id));

      // 8. Present to projector emits embedUrl
      const presentRes = await fetch(`${BASE_URL}/api/media/${ytPayload.item.id}/present`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({ slideIndex: 0 }),
      });
      assert.equal(presentRes.status, 200);
      const presState = await presentRes.json();
      const activeSlide = presState.slides?.[0];
      assert.equal(activeSlide?.storageStatus, 'external_embed');
      assert.ok(activeSlide?.embedUrl?.includes('youtube-nocookie.com/embed/aqz-KE-bpKQ'));

      // 9. Import Google Slides authorized embed
      const execGs = await fetch(`${BASE_URL}/api/media/import/execute`, {
        method: 'POST',
        headers: jsonHeaders,
        body: JSON.stringify({
          url: gsUrl,
          customTitle: '__TEST_GSLIDES_EMBED__',
          category: 'TestImport',
        }),
      });
      const gsPayload = await execGs.json();
      assert.ok(execGs.status === 200 || execGs.status === 201, `Unexpected GS status ${execGs.status}: ${JSON.stringify(gsPayload)}`);
      assert.ok(gsPayload.item?.id);
      createdMediaIds.push(gsPayload.item.id);
      if (gsPayload.job?.id) createdJobIds.push(gsPayload.job.id);
      assert.equal(gsPayload.item.provider, 'google_slides');
      assert.equal(gsPayload.item.media_type, 'presentation');
      assert.ok(gsPayload.item.embed_url?.includes('docs.google.com/presentation/d/'));
      assert.ok(gsPayload.item.embed_url?.includes('/embed'));

      // 10. Jobs listing contains our completed jobs
      const jobsRes = await fetch(`${BASE_URL}/api/media/import/jobs?limit=20`);
      assert.equal(jobsRes.status, 200);
      const jobsList = await jobsRes.json();
      assert.ok(jobsList.some((j: { id: string }) => j.id === ytPayload.job.id));
    } finally {
      // Cleanup DB rows safely
      for (const id of createdMediaIds) {
        await fetch(`${BASE_URL}/api/media/${id}`, { method: 'DELETE', headers: authHeaders });
      }
      for (const jid of createdJobIds) {
        await fetch(`${BASE_URL}/api/media/import/jobs/${encodeURIComponent(jid)}`, { method: 'DELETE', headers: authHeaders });
      }
      // Reset projector live state back to clean hidden/empty
      await fetch(`${BASE_URL}/api/presentation/hide`, { method: 'POST', headers: authHeaders }).catch(() => {});
    }
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, { method: 'POST', headers: authHeaders });
  }
});
