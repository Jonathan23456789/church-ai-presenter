import './helpers/isolatedDbSetup';
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildOfficialYouTubeEmbedUrl,
  classifyGenericMediaError,
  classifyYouTubeError,
  compatibilityBadgeMeta,
  extractGoogleDriveIdFromUrl,
  extractGoogleSlidesIdFromUrl,
  extractVimeoIdFromUrl,
  isTrustedEmbedOrigin,
  isTrustedEmbedUrl,
  parseYouTubeUrl,
  resolvePlaybackPlan,
} from '../src/shared/playbackEngine';
import { getDb } from '../server/db';
import { updateMediaPlaybackStatus, deleteMediaItem, getMediaById } from '../server/mediaService';
import { analyzeMediaUrl } from '../server/mediaImport/importService';
import { buildMediaSlides } from '../server/presentationState';

const BASE_URL = 'http://127.0.0.1:3000';

test('parseYouTubeUrl handles watch, youtu.be, embed, shorts, live, playlists, timestamps, and rejects channels/invalid IDs', () => {
  const watch = parseYouTubeUrl('https://www.youtube.com/watch?v=aqz-KE-bpKQ&t=90s');
  assert.equal(watch.valid, true);
  assert.equal(watch.kind, 'video');
  assert.equal(watch.videoId, 'aqz-KE-bpKQ');
  assert.equal(watch.startSeconds, 90);
  assert.equal(watch.normalizedUrl, 'https://www.youtube.com/watch?v=aqz-KE-bpKQ');

  const shortLink = parseYouTubeUrl('https://youtu.be/aqz-KE-bpKQ?t=1m15s');
  assert.equal(shortLink.valid, true);
  assert.equal(shortLink.videoId, 'aqz-KE-bpKQ');
  assert.equal(shortLink.startSeconds, 75);

  const shorts = parseYouTubeUrl('https://www.youtube.com/shorts/aqz-KE-bpKQ');
  assert.equal(shorts.valid, true);
  assert.equal(shorts.kind, 'shorts');
  assert.equal(shorts.videoId, 'aqz-KE-bpKQ');

  const live = parseYouTubeUrl('https://www.youtube.com/live/aqz-KE-bpKQ');
  assert.equal(live.valid, true);
  assert.equal(live.kind, 'live');
  assert.equal(live.videoId, 'aqz-KE-bpKQ');

  const embed = parseYouTubeUrl('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ');
  assert.equal(embed.valid, true);
  assert.equal(embed.kind, 'embed');
  assert.equal(embed.videoId, 'aqz-KE-bpKQ');

  const playlist = parseYouTubeUrl('https://www.youtube.com/playlist?list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
  assert.equal(playlist.valid, true);
  assert.equal(playlist.kind, 'playlist');
  assert.equal(playlist.playlistId, 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf');
  assert.equal(playlist.videoId, null);

  const channel = parseYouTubeUrl('https://www.youtube.com/@GoogleDevelopers');
  assert.equal(channel.valid, false);
  assert.equal(channel.kind, 'channel');
  assert.ok(channel.errorReasonEn?.toLowerCase().includes('channel'));

  const channelId = parseYouTubeUrl('https://www.youtube.com/channel/UC_x5XG1OV2P6uZZ5FSM9Ttw');
  assert.equal(channelId.valid, false);
  assert.equal(channelId.kind, 'channel');

  const badId = parseYouTubeUrl('https://www.youtube.com/watch?v=short');
  assert.equal(badId.valid, false);
  assert.equal(badId.kind, 'invalid');
});

test('buildOfficialYouTubeEmbedUrl produces clean deduplicated youtube-nocookie URL with origin and enablejsapi', () => {
  const url = buildOfficialYouTubeEmbedUrl('aqz-KE-bpKQ', {
    origin: 'http://127.0.0.1:3000',
    autoplay: true,
    muted: true,
    startSeconds: 42.9,
  });
  assert.ok(url);
  const parsed = new URL(url!);
  assert.equal(parsed.origin, 'https://www.youtube-nocookie.com');
  assert.equal(parsed.pathname, '/embed/aqz-KE-bpKQ');
  assert.equal(parsed.searchParams.get('enablejsapi'), '1');
  assert.equal(parsed.searchParams.get('origin'), 'http://127.0.0.1:3000');
  assert.equal(parsed.searchParams.get('autoplay'), '1');
  assert.equal(parsed.searchParams.get('mute'), '1');
  assert.equal(parsed.searchParams.get('start'), '42');
  assert.equal(parsed.searchParams.get('rel'), '0');

  const plUrl = buildOfficialYouTubeEmbedUrl(null, {
    playlistId: 'PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf',
    origin: 'http://127.0.0.1:3000',
  });
  assert.ok(plUrl?.includes('/embed/videoseries?'));
  assert.ok(plUrl?.includes('listType=playlist'));
});

test('isTrustedEmbedOrigin and isTrustedEmbedUrl enforce strict allowlist with zero wildcard trust', () => {
  assert.equal(isTrustedEmbedOrigin('https://www.youtube-nocookie.com', 'youtube'), true);
  assert.equal(isTrustedEmbedOrigin('https://player.vimeo.com', 'vimeo'), true);
  assert.equal(isTrustedEmbedOrigin('*', 'youtube'), false);
  assert.equal(isTrustedEmbedOrigin('null', 'youtube'), false);
  assert.equal(isTrustedEmbedOrigin('https://evil.example.com', 'youtube'), false);
  assert.equal(isTrustedEmbedOrigin('https://player.vimeo.com', 'youtube'), false);
  assert.equal(isTrustedEmbedUrl('https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ'), true);
  assert.equal(isTrustedEmbedUrl('https://evil.example.com/embed/123'), false);
  assert.equal(isTrustedEmbedUrl('javascript:alert(1)'), false);
});

test('provider ID extraction and centralized error taxonomy map all YouTube codes cleanly', () => {
  assert.equal(extractVimeoIdFromUrl('https://vimeo.com/76979871'), '76979871');
  assert.equal(extractGoogleSlidesIdFromUrl('https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrSt/edit'), '1AbCdEfGhIjKlMnOpQrSt');
  assert.equal(extractGoogleDriveIdFromUrl('https://drive.google.com/file/d/1XyZaBcDeFgHiJkLmNoPq/view'), '1XyZaBcDeFgHiJkLmNoPq');

  for (const code of [2, 5, 100, 101, 150, 153]) {
    const info = classifyYouTubeError(code);
    assert.equal(info.providerCode, code);
    assert.ok(info.titleEn.length > 0 && info.titleAr.length > 0);
    assert.ok(info.messageEn.length > 0 && info.messageAr.length > 0);
    assert.ok(info.suggestedActions.length >= 2);
  }
  assert.equal(classifyYouTubeError(101).compatibilityStatus, 'EMBEDDING_DISABLED');
  assert.equal(classifyYouTubeError(150).compatibilityStatus, 'EMBEDDING_DISABLED');
  assert.equal(classifyYouTubeError(100).compatibilityStatus, 'RESTRICTED');
  assert.equal(classifyYouTubeError(153).retryable, true);

  const offline = classifyGenericMediaError('OFFLINE_EXTERNAL_MEDIA', 'youtube');
  assert.equal(offline.compatibilityStatus, 'TEMPORARILY_UNAVAILABLE');
  assert.equal(compatibilityBadgeMeta('READY_TO_EMBED', 'en').label, 'Ready to Play');
  assert.equal(compatibilityBadgeMeta('EMBEDDING_DISABLED', 'en').label, 'External Playback');
});

test('resolvePlaybackPlan selects OFFICIAL_EMBED, AUTHORIZED_CLOUD_PREVIEW, and local offline strategies accurately', () => {
  const ytPlan = resolvePlaybackPlan({
    provider: 'youtube',
    storageStatus: 'external_embed',
    sourceUrl: 'https://youtu.be/aqz-KE-bpKQ',
    embedUrl: 'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ',
    origin: BASE_URL,
  });
  assert.equal(ytPlan.strategy, 'OFFICIAL_EMBED');
  assert.equal(ytPlan.useOfficialYouTubeApi, true);
  assert.equal(ytPlan.isOfflineSafe, false);
  assert.ok(ytPlan.embedUrl?.includes('enablejsapi=1'));

  const slidesPlan = resolvePlaybackPlan({
    provider: 'google_slides',
    storageStatus: 'external_embed',
    sourceUrl: 'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrSt/edit',
    embedUrl: 'https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrSt/embed',
  });
  assert.equal(slidesPlan.strategy, 'AUTHORIZED_CLOUD_PREVIEW');

  const localPlan = resolvePlaybackPlan({
    provider: 'local',
    storageStatus: 'local',
    mediaType: 'video',
    streamUrl: '/api/media/1/stream',
  });
  assert.equal(localPlan.strategy, 'NATIVE_VIDEO');
  assert.equal(localPlan.isOfflineSafe, true);
});

test('live server security headers omit COEP credentialless and enforce strict CSP frame-src allowlist', async () => {
  const htmlRes = await fetch(`${BASE_URL}/present`);
  assert.equal(htmlRes.status, 200);
  const coep = htmlRes.headers.get('cross-origin-embedder-policy');
  const csp = htmlRes.headers.get('content-security-policy') || '';
  assert.equal(coep, null, 'COEP must not be set on HTML responses because it breaks YouTube/Vimeo embeds');
  assert.ok(csp.includes('frame-src'), 'Expected CSP frame-src header on HTML page');
  assert.ok(csp.includes('https://www.youtube-nocookie.com'));
  assert.ok(csp.includes('https://player.vimeo.com'));
  assert.equal(htmlRes.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(htmlRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.equal(htmlRes.headers.get('cross-origin-opener-policy'), 'same-origin');
});

test('analyzeMediaUrl rejects YouTube channels honestly and persists playback metadata & status updates cleanly', async () => {
  const channelAnalysis = await analyzeMediaUrl('https://www.youtube.com/@GoogleDevelopers');
  assert.equal(channelAnalysis.ok, false);
  assert.ok(channelAnalysis.errorMessage?.toLowerCase().includes('channel'));

  // Test DB persistence, slide propagation, and playback-status update, then clean up completely
  const db = getDb();
  const insert = db
    .prepare(
      `INSERT INTO media_items (
        title, original_filename, media_type, mime_type, file_ext, file_size,
        file_path, source_url, original_url, provider, provider_content_id,
        storage_status, playback_strategy, compatibility_status, processing_status, embed_url
      ) VALUES (?, ?, 'video', 'video/youtube-embed', '.embed', 0, '', ?, ?, 'youtube', 'aqz-KE-bpKQ',
        'external_embed', 'OFFICIAL_EMBED', 'READY_TO_EMBED', 'ready', ?)`
    )
    .run(
      'Phase2 Test Video',
      'Phase2 Test Video.embed',
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      'https://youtu.be/aqz-KE-bpKQ',
      'https://www.youtube-nocookie.com/embed/aqz-KE-bpKQ?rel=0&playsinline=1&modestbranding=1&enablejsapi=1'
    );
  const id = Number(insert.lastInsertRowid);
  try {
    const item = getMediaById(id)!;
    assert.equal(item.original_url, 'https://youtu.be/aqz-KE-bpKQ');
    assert.equal(item.provider_content_id, 'aqz-KE-bpKQ');
    assert.equal(item.playback_strategy, 'OFFICIAL_EMBED');
    assert.equal(item.compatibility_status, 'READY_TO_EMBED');

    const built = buildMediaSlides(item);
    assert.equal(built.slides[0].playbackStrategy, 'OFFICIAL_EMBED');
    assert.equal(built.slides[0].compatibilityStatus, 'READY_TO_EMBED');
    assert.equal(built.slides[0].providerContentId, 'aqz-KE-bpKQ');

    // Direct isolated DB status round-trip
    const statusDirect = updateMediaPlaybackStatus(id, {
      compatibilityStatus: 'EMBEDDING_DISABLED',
      error: { code: 'YOUTUBE_EMBED_DISABLED', providerCode: 101, titleEn: 'Embed Disabled', titleAr: 'تم تعطيل التضمين', messageEn: 'Embed blocked', messageAr: 'محظور', retryable: false, userActionRequired: true, compatibilityStatus: 'EMBEDDING_DISABLED', suggestedActions: ['open_source'], occurredAt: new Date().toISOString() },
    })!;
    assert.equal(statusDirect.compatibility_status, 'EMBEDDING_DISABLED');
    assert.ok(statusDirect.last_error_json?.includes('YOUTUBE_EMBED_DISABLED'));

    // Restore cleanly
    const restored = updateMediaPlaybackStatus(id, {
      compatibilityStatus: 'READY_TO_EMBED',
      markPlayed: true,
      clearError: true,
    })!;
    assert.equal(restored.compatibility_status, 'READY_TO_EMBED');
    assert.ok(restored.last_played_at);
    assert.equal(restored.last_error_json, '');

    // Live HTTP /api/media/:id/playback-status round-trip using a live-uploaded SVG asset
    const sessRes = await fetch(`${BASE_URL}/api/studio/session`, {
      headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
    });
    assert.equal(sessRes.status, 200);
    const cookie = (sessRes.headers.getSetCookie?.() || [])[0]?.split(';')[0] || '';
    const { csrfToken } = (await sessRes.json()) as { csrfToken: string };
    const authHeaders = { Cookie: cookie, 'x-studio-csrf': csrfToken };

    const form = new FormData();
    form.append(
      'files',
      new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10"/></svg>'], {
        type: 'image/svg+xml',
      }),
      'playback_status_test.svg'
    );
    const upRes = await fetch(`${BASE_URL}/api/media/upload`, { method: 'POST', headers: authHeaders, body: form });
    assert.equal(upRes.status, 201);
    const upJson = (await upRes.json()) as { uploaded: Array<{ id: number }> };
    const liveId = upJson.uploaded[0].id;
    try {
      const statusRes = await fetch(`${BASE_URL}/api/media/${liveId}/playback-status`, {
        method: 'POST',
        headers: { ...authHeaders, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          compatibilityStatus: 'RESTRICTED',
          error: { code: 'PROVIDER_RESTRICTED', providerCode: 403 },
        }),
      });
      assert.equal(statusRes.status, 200);
      const fetched = (await (await fetch(`${BASE_URL}/api/media/${liveId}`)).json()) as {
        compatibility_status: string;
        last_error_json?: string;
      };
      assert.equal(fetched.compatibility_status, 'RESTRICTED');
      assert.ok(fetched.last_error_json?.includes('PROVIDER_RESTRICTED'));
    } finally {
      await fetch(`${BASE_URL}/api/media/${liveId}`, { method: 'DELETE', headers: authHeaders });
      await fetch(`${BASE_URL}/api/studio/session/revoke`, { method: 'POST', headers: authHeaders });
    }
  } finally {
    deleteMediaItem(id);
  }
});
