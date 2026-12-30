// © 2026 Jonathan. All Rights Reserved.
// End-to-end HTTP integration & security verification for the Churchly Ecosystem Expansion features:
// - Auth/CSRF enforcement across all new Studio mutations
// - Feature #1: Service Plan readiness & missing media detection (via real sec.cue field)
// - Feature #2: Churchly Connect publishing, privacy stripping, visibility toggle, notifications, consent profile
// - Feature #4: Smart Lyric Slide Auto-Splitter (verbatim Arabic & English preservation)
// - Feature #7: Bible Study Verse Highlights & Study Collections CRUD
// - Feature #8: Subtitle display & output routing settings + SRT conversion endpoint contract
// - Feature #9: Live interaction enable/disable guard + Q&A cooldown rate-limit
// - Feature #10: Media library health & duplicate scanner
// - Feature #11: Multi-room & campus isolated output routing (primary state untouched)
// - Feature #12: Ecosystem sync health telemetry + idempotency key replay
// - Feature #13: Safe unified templates CRUD, export, import, XSS/prototype-pollution/checksum rejection
import assert from 'node:assert/strict';
import test from 'node:test';

const BASE = 'http://127.0.0.1:3000';

async function getSession() {
  const res = await fetch(`${BASE}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200, 'Session bootstrap should succeed');
  const setCookie = res.headers.getSetCookie?.() || [];
  const rawCookie = setCookie.length ? setCookie[0].split(';')[0] : (res.headers.get('set-cookie') || '').split(';')[0];
  assert.ok(rawCookie.includes('churchly_session='), 'Expected HttpOnly session cookie');
  const data = (await res.json()) as { csrfToken: string; authenticated: boolean };
  assert.equal(data.authenticated, true);
  assert.ok(data.csrfToken);
  return {
    cookie: rawCookie,
    csrfToken: data.csrfToken,
    headers: {
      Cookie: rawCookie,
      'x-studio-csrf': data.csrfToken,
      'Content-Type': 'application/json',
    },
  };
}

test('Security: ecosystem mutations reject missing session (401) and missing CSRF (403)', async () => {
  const s = await getSession();
  const protectedMutations: Array<{ method: string; url: string; body: unknown }> = [
    { method: 'POST', url: '/api/studio/connect/publications', body: { entityType: 'resource', title: 'X' } },
    { method: 'PUT', url: '/api/studio/connect/settings', body: { shareCalendar: true } },
    { method: 'POST', url: '/api/studio/connect/notifications', body: { title: 'Hi', body: 'World' } },
    { method: 'POST', url: '/api/bible/highlights', body: { bookCode: 'JHN', chapter: 3, verse: 16, color: 'pink' } },
    { method: 'POST', url: '/api/bible/study-collections', body: { name: 'Grace' } },
    { method: 'PUT', url: '/api/subtitles/settings', body: { fontSizePx: 28 } },
    { method: 'PUT', url: '/api/congregation/interaction-settings', body: { interactionEnabled: true } },
    { method: 'POST', url: '/api/rooms', body: { name: 'Test Hall' } },
    { method: 'POST', url: '/api/ecosystem/templates', body: { templateKind: 'lyric_style', name: 'T', payload: {} } },
    { method: 'POST', url: '/api/ecosystem/templates/import', body: { bundle: {} } },
  ];

  for (const ep of protectedMutations) {
    const noAuth = await fetch(`${BASE}${ep.url}`, {
      method: ep.method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ep.body),
    });
    assert.equal(noAuth.status, 401, `${ep.method} ${ep.url} should return 401 without session`);

    const noCsrf = await fetch(`${BASE}${ep.url}`, {
      method: ep.method,
      headers: { Cookie: s.cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(ep.body),
    });
    assert.equal(noCsrf.status, 403, `${ep.method} ${ep.url} should return 403 without CSRF`);
  }

  const readNoAuth = await fetch(`${BASE}/api/studio/connect/overview`);
  assert.equal(readNoAuth.status, 401, 'GET /api/studio/connect/overview should require session');
});

test('Feature #1: Service Plan readiness accurately detects empty sections and missing media cues', async () => {
  const s = await getSession();
  let planId = 0;
  try {
    const createRes = await fetch(`${BASE}/api/service-plans`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        name: '__QA_Readiness_Test__',
        notes: 'Private backstage note for operator only',
        status: 'draft',
        is_template: false,
        sections: [
          { id: 's1', sectionType: 'opening', title: 'Welcome', durationSec: 180, notes: '' },
          { id: 's2', sectionType: 'hymns', title: 'Worship Empty', durationSec: 300, notes: '' },
          {
            id: 's3',
            sectionType: 'video',
            title: 'Broken Video Cue',
            durationSec: 240,
            cue: { itemType: 'video', title: 'Missing Clip', mediaId: 99999999 },
          },
        ],
      }),
    });
    assert.ok(createRes.status === 200 || createRes.status === 201, `Expected 200/201, got ${createRes.status}`);
    const created = (await createRes.json()) as { id: number };
    planId = created.id;

    const rRes = await fetch(`${BASE}/api/service-plans/${planId}/readiness`);
    assert.equal(rRes.status, 200);
    const report = (await rRes.json()) as {
      planId: number;
      totalSections: number;
      emptySections: Array<{ title: string }>;
      missingMedia: Array<{ mediaId: number; reason: string }>;
      readinessPct: number;
      readyForLive: boolean;
    };
    assert.equal(report.planId, planId);
    assert.equal(report.totalSections, 3);
    assert.ok(report.emptySections.some((e) => e.title === 'Worship Empty'));
    assert.ok(report.missingMedia.some((m) => m.mediaId === 99999999 && m.reason === 'MEDIA_RECORD_DELETED'));
    assert.equal(report.readyForLive, false);
    assert.ok(report.readinessPct < 100);
  } finally {
    if (planId > 0) {
      await fetch(`${BASE}/api/service-plans/${planId}`, { method: 'DELETE', headers: s.headers });
    }
  }
});

test('Feature #2: Churchly Connect publishes sanitized items, strips private service notes, toggles visibility, sends notification, saves consent profile', async () => {
  const s = await getSession();
  let planId = 0;
  let pubServiceId = 0;
  let pubCustomId = 0;
  try {
    // Create a service plan containing a PRIVATE note that must NOT leak to /api/connect/public/feed
    const planRes = await fetch(`${BASE}/api/service-plans`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        name: '__QA_Connect_Sunday__',
        notes: 'TOP_SECRET_OPERATOR_BACKSTAGE_NOTE_DO_NOT_LEAK',
        status: 'prepared',
        scheduled_date: '2026-12-27',
        sections: [{ id: 's1', sectionType: 'opening', title: 'Opening', durationSec: 300, notes: 'PRIVATE_SEC' }],
      }),
    });
    assert.ok(planRes.status === 200 || planRes.status === 201, `Expected 200/201, got ${planRes.status}`);
    planId = ((await planRes.json()) as { id: number }).id;

    // Publish service plan to Connect
    const pubSvcRes = await fetch(`${BASE}/api/studio/connect/publications`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ entityType: 'service', entityId: planId, isPublished: true }),
    });
    assert.equal(pubSvcRes.status, 201);
    const pubSvc = (await pubSvcRes.json()) as { id: number };
    pubServiceId = pubSvc.id;

    // Publish custom scripture/resource
    const pubRes = await fetch(`${BASE}/api/studio/connect/publications`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        entityType: 'resource',
        title: '__QA_Connect_Guide__',
        body: 'Public weekly study guide for members.',
        isPublished: true,
      }),
    });
    assert.equal(pubRes.status, 201);
    pubCustomId = ((await pubRes.json()) as { id: number }).id;

    // Verify public feed includes both and strictly strips private notes
    const feedRes = await fetch(`${BASE}/api/connect/public/feed`);
    assert.equal(feedRes.status, 200);
    const feedText = await feedRes.text();
    assert.ok(feedText.includes('__QA_Connect_Sunday__'), 'Published service should appear on Connect feed');
    assert.ok(feedText.includes('__QA_Connect_Guide__'), 'Published resource should appear on Connect feed');
    assert.ok(!feedText.includes('TOP_SECRET_OPERATOR_BACKSTAGE_NOTE_DO_NOT_LEAK'), 'Private service plan notes must NEVER leak to Connect');
    assert.ok(!feedText.includes('PRIVATE_SEC'), 'Private section notes must NEVER leak to Connect');

    // Toggle visibility off -> hidden from public feed
    const hideRes = await fetch(`${BASE}/api/studio/connect/publications/${pubCustomId}`, {
      method: 'PATCH',
      headers: s.headers,
      body: JSON.stringify({ isPublished: false }),
    });
    assert.equal(hideRes.status, 200);
    const feedAfterHide = await (await fetch(`${BASE}/api/connect/public/feed`)).text();
    assert.ok(!feedAfterHide.includes('__QA_Connect_Guide__'), 'Unpublished item must disappear from Connect feed');

    // Save consent-based member profile
    const profRes = await fetch(`${BASE}/api/connect/public/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        deviceKey: 'qa-device-key-test-123456',
        displayName: 'QA Member',
        preferredLang: 'ar',
        notificationsConsent: true,
      }),
    });
    assert.equal(profRes.status, 200);
    const profJson = (await profRes.json()) as { ok: boolean; profile: { display_name: string; notifications_consent: number } };
    assert.equal(profJson.ok, true);
    assert.equal(profJson.profile.display_name, 'QA Member');
    assert.equal(profJson.profile.notifications_consent, 1);
  } finally {
    if (pubCustomId > 0) await fetch(`${BASE}/api/studio/connect/publications/${pubCustomId}`, { method: 'DELETE', headers: s.headers });
    if (pubServiceId > 0) await fetch(`${BASE}/api/studio/connect/publications/${pubServiceId}`, { method: 'DELETE', headers: s.headers });
    if (planId > 0) await fetch(`${BASE}/api/service-plans/${planId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('Feature #4: Smart Lyric Slide Auto-Splitter preserves exact Arabic & English wording verbatim', async () => {
  const raw = [
    'الرب راعي فلا يعوزني شيء',
    'في مراع خضر يربضني',
    'إلى مياه الراحة يوردني',
    'يرد نفسي يهديني',
    'إلى سبل البر من أجل اسمه',
    '',
    'Amazing grace how sweet the sound',
    'That saved a wretch like me',
  ].join('\n');

  const s = await getSession();
  const res = await fetch(`${BASE}/api/lyrics/auto-split`, {
    method: 'POST',
    headers: s.headers,
    body: JSON.stringify({ lyrics: raw, maxLinesPerSlide: 3 }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { slides: string[]; count: number };
  assert.equal(data.count, 3);
  assert.equal(data.slides[0].split('\n').length, 3);
  assert.equal(data.slides[1].split('\n').length, 2);
  assert.equal(data.slides[2], 'Amazing grace how sweet the sound\nThat saved a wretch like me');
  const origLines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  const splitLines = data.slides.flatMap((s) => s.split('\n').map((l) => l.trim()).filter(Boolean));
  assert.deepEqual(splitLines, origLines, 'Auto-split must preserve every line verbatim without modification');
});

test('Feature #7: Bible Study Verse Highlights & Study Collections CRUD work end-to-end', async () => {
  const s = await getSession();
  let highlightId = 0;
  let collectionId = 0;
  let itemId = 0;
  try {
    const hRes = await fetch(`${BASE}/api/bible/highlights`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        translation: 'SVD',
        bookCode: 'PSA',
        chapter: 23,
        verse: 1,
        color: 'gold',
        note: '__QA_STUDY_NOTE__',
      }),
    });
    assert.equal(hRes.status, 201);
    const h = (await hRes.json()) as { id: number; color: string; note: string };
    highlightId = h.id;
    assert.equal(h.color, 'gold');
    assert.equal(h.note, '__QA_STUDY_NOTE__');

    const cRes = await fetch(`${BASE}/api/bible/study-collections`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ name: '__QA_Hope_Collection__', topic: 'Hope' }),
    });
    assert.equal(cRes.status, 201);
    const col = (await cRes.json()) as { id: number; name: string };
    collectionId = col.id;

    const iRes = await fetch(`${BASE}/api/bible/study-collections/${collectionId}/items`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        translation: 'WEB',
        bookCode: 'ROM',
        chapter: 8,
        verseStart: 28,
        verseText: 'We know that all things work together for good.',
        studyNote: 'Keep separate from Scripture text',
      }),
    });
    assert.equal(iRes.status, 201);
    const item = (await iRes.json()) as { id: number };
    itemId = item.id;

    const listRes = await fetch(`${BASE}/api/bible/study-collections`);
    assert.equal(listRes.status, 200);
    const cols = (await listRes.json()) as Array<{ id: number; items: Array<{ id: number }> }>;
    const found = cols.find((c) => c.id === collectionId);
    assert.ok(found, 'Created collection must appear in GET list');
    assert.ok(found.items.some((x) => x.id === itemId), 'Passage item must be nested in collection');
  } finally {
    if (itemId > 0) await fetch(`${BASE}/api/bible/study-collections/items/${itemId}`, { method: 'DELETE', headers: s.headers });
    if (collectionId > 0) await fetch(`${BASE}/api/bible/study-collections/${collectionId}`, { method: 'DELETE', headers: s.headers });
    if (highlightId > 0) await fetch(`${BASE}/api/bible/highlights/${highlightId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('Feature #8 & #10: Subtitle display settings persist & media health scan returns valid counts', async () => {
  const s = await getSession();
  const prevSettings = (await (await fetch(`${BASE}/api/subtitles/settings`)).json()) as Record<string, unknown>;
  try {
    const putRes = await fetch(`${BASE}/api/subtitles/settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ fontSizePx: 34, position: 'top', showOnAudience: true }),
    });
    assert.equal(putRes.status, 200);
    const updated = (await putRes.json()) as { fontSizePx: number; position: string; showOnAudience: boolean };
    assert.equal(updated.fontSizePx, 34);
    assert.equal(updated.position, 'top');
    assert.equal(updated.showOnAudience, true);

    // Invalid/missing media SRT export returns 404
    const srtRes = await fetch(`${BASE}/api/media/99999999/subtitles/export.srt`);
    assert.equal(srtRes.status, 404);

    // Media health scan
    const scanRes = await fetch(`${BASE}/api/media/health-scan`);
    assert.equal(scanRes.status, 200);
    const scan = (await scanRes.json()) as {
      totalItems: number;
      localOkCount: number;
      externalCount: number;
      missingFiles: unknown[];
      duplicates: unknown[];
    };
    assert.equal(typeof scan.totalItems, 'number');
    assert.equal(typeof scan.localOkCount, 'number');
    assert.ok(Array.isArray(scan.missingFiles));
    assert.ok(Array.isArray(scan.duplicates));
  } finally {
    await fetch(`${BASE}/api/subtitles/settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify(prevSettings),
    });
  }
});

test('Feature #9: Live interaction toggle blocks public submissions (403) when disabled and Q&A enforces cooldown', async () => {
  const s = await getSession();
  try {
    // Disable live interaction
    const offRes = await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: false }),
    });
    assert.equal(offRes.status, 200);

    const blocked = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ question: 'Should be blocked while paused' }),
    });
    assert.equal(blocked.status, 403, 'Public Q&A submission must return 403 when interaction is paused');

    // Re-enable live interaction
    const onRes = await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    });
    assert.equal(onRes.status, 200);

    // Submit a question and immediately hit cooldown (429)
    const q1 = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: '__QA_Cooldown_Q1__', authorLabel: 'QA' }),
    });
    assert.equal(q1.status, 201);
    const q1Data = (await q1.json()) as { id?: number };

    const q2 = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: '__QA_Cooldown_Q2__', authorLabel: 'QA' }),
    });
    assert.equal(q2.status, 429, 'Immediate duplicate Q&A submission must trigger 5s cooldown (429)');

    // Mark dismissed so it never stays queued on live moderation board
    if (q1Data.id) {
      await fetch(`${BASE}/api/congregation/questions/${q1Data.id}`, {
        method: 'PATCH',
        headers: s.headers,
        body: JSON.stringify({ status: 'dismissed' }),
      });
    }
  } finally {
    await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    });
  }
});

test('Feature #11: Multi-room output isolation keeps primary projector state untouched and protects primary room deletion', async () => {
  const s = await getSession();
  let roomId = 0;
  let roomSlug = '';
  try {
    const primaryBefore = (await (
      await fetch(`${BASE}/api/presentation/state`, { headers: { Cookie: s.cookie } })
    ).json()) as { activeTitle: string };

    const createRes = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        name: '__QA_Youth_Hall__',
        location: 'Floor 2',
        outputProfile: 'projector_16_9',
        syncMode: 'independent',
      }),
    });
    assert.equal(createRes.status, 201);
    const room = (await createRes.json()) as { id: number; slug: string; is_primary: number };
    roomId = room.id;
    roomSlug = room.slug;
    assert.equal(room.is_primary, 0);

    // Push custom slide strictly to the independent Youth Hall
    const pushRes = await fetch(`${BASE}/api/rooms/${roomSlug}/push`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        activeTitle: '__QA_YOUTH_EXCLUSIVE_SLIDE__',
        isPresenting: true,
        slides: [{ id: 'y1', itemType: 'custom', title: '__QA_YOUTH_EXCLUSIVE_SLIDE__', body: 'Youth Night!', direction: 'ltr' }],
      }),
    });
    assert.equal(pushRes.status, 200);

    const roomState = (await (await fetch(`${BASE}/api/rooms/${roomSlug}/state`)).json()) as {
      mirroredFromPrimary: boolean;
      state: { activeTitle: string };
    };
    assert.equal(roomState.mirroredFromPrimary, false);
    assert.equal(roomState.state.activeTitle, '__QA_YOUTH_EXCLUSIVE_SLIDE__');

    const primaryAfter = (await (
      await fetch(`${BASE}/api/presentation/state`, { headers: { Cookie: s.cookie } })
    ).json()) as { activeTitle: string };
    assert.equal(primaryAfter.activeTitle, primaryBefore.activeTitle, 'Primary sanctuary state must NOT be overwritten by independent room push');

    // Primary room deletion must be refused
    const roomsList = (await (await fetch(`${BASE}/api/rooms`)).json()) as Array<{ id: number; is_primary: number }>;
    const primaryRoom = roomsList.find((r) => r.is_primary === 1);
    assert.ok(primaryRoom, 'Primary sanctuary room must exist');
    const delPrimary = await fetch(`${BASE}/api/rooms/${primaryRoom.id}`, { method: 'DELETE', headers: s.headers });
    assert.equal(delPrimary.status, 400, 'Deleting primary room must be rejected with 400');
  } finally {
    if (roomId > 0) await fetch(`${BASE}/api/rooms/${roomId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('Feature #12: Ecosystem sync health reports valid telemetry and x-idempotency-key replays cached response', async () => {
  const s = await getSession();
  const statusRes = await fetch(`${BASE}/api/ecosystem/sync/status`);
  assert.equal(statusRes.status, 200);
  const status = (await statusRes.json()) as { healthy: boolean; roomsCount: number; connectedClients: { total: number } };
  assert.equal(status.healthy, true);
  assert.ok(status.roomsCount >= 1);
  assert.equal(typeof status.connectedClients.total, 'number');

  const idemKey = `qa-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let createdId = 0;
  try {
    const r1 = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { ...s.headers, 'x-idempotency-key': idemKey },
      body: JSON.stringify({
        templateKind: 'lyric_style',
        name: '__QA_Idem_Template__',
        payload: { fontSize: 48, accentColor: '#EC4899' },
      }),
    });
    assert.equal(r1.status, 201);
    const body1 = (await r1.json()) as { id: number };
    createdId = body1.id;

    const r2 = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { ...s.headers, 'x-idempotency-key': idemKey },
      body: JSON.stringify({
        templateKind: 'lyric_style',
        name: '__QA_Idem_Template__',
        payload: { fontSize: 48, accentColor: '#EC4899' },
      }),
    });
    assert.equal(r2.status, 201);
    assert.equal(r2.headers.get('x-idempotency-replayed'), '1', 'Second request with identical idempotency key must replay cached response');
    const body2 = (await r2.json()) as { id: number };
    assert.equal(body2.id, body1.id, 'Idempotent replay must return the exact same template record without duplicating');
  } finally {
    if (createdId > 0) await fetch(`${BASE}/api/ecosystem/templates/${createdId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('Feature #13: Safe Unified Template Library exports/imports valid checksum bundles and rejects unsafe payloads', async () => {
  const s = await getSession();
  let tplId = 0;
  let importedId = 0;
  try {
    const createRes = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        templateKind: 'presentation',
        category: 'worship',
        name: '__QA_Pink_Sanctuary__',
        description: 'Reusable Churchly theme template',
        payload: { backgroundColor: '#1F1326', accentColor: '#EC4899', fontSize: 46 },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { id: number };
    tplId = created.id;

    // Export bundle
    const exportRes = await fetch(`${BASE}/api/ecosystem/templates/${tplId}/export`);
    assert.equal(exportRes.status, 200);
    const bundle = (await exportRes.json()) as {
      format: string;
      checksum: string;
      name: string;
      payload: Record<string, unknown>;
    };
    assert.equal(bundle.format, 'churchly-template-v1');
    assert.ok(bundle.checksum.length >= 16);

    // Import valid bundle
    const importRes = await fetch(`${BASE}/api/ecosystem/templates/import`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ bundle }),
    });
    assert.equal(importRes.status, 201);
    importedId = ((await importRes.json()) as { id: number }).id;

    // Reject tampered checksum
    const badChecksum = await fetch(`${BASE}/api/ecosystem/templates/import`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ bundle: { ...bundle, checksum: 'deadbeef00000000' } }),
    });
    assert.equal(badChecksum.status, 400, 'Tampered checksum bundle must be rejected');

    // Reject XSS script payload
    const badXss = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        templateKind: 'presentation',
        name: '__QA_Bad_XSS__',
        payload: { html: '<script>alert(1)</script>' },
      }),
    });
    assert.equal(badXss.status, 400, 'Template containing <script> must be rejected');

    // Reject prototype pollution key
    const badProto = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: s.headers,
      body: '{"templateKind":"presentation","name":"BadProto","payload":{"__proto__":{"polluted":true}}}',
    });
    assert.equal(badProto.status, 400, 'Template containing __proto__ must be rejected');
  } finally {
    if (importedId > 0) await fetch(`${BASE}/api/ecosystem/templates/${importedId}`, { method: 'DELETE', headers: s.headers });
    if (tplId > 0) await fetch(`${BASE}/api/ecosystem/templates/${tplId}`, { method: 'DELETE', headers: s.headers });
  }
});
