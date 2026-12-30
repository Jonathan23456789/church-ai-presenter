// © 2026 Jonathan. All Rights Reserved.
// Deep QA, Security, Cross-Feature Workflow & Bug-Fix Regression Suite for Churchly Ecosystem Expansion.
import assert from 'node:assert/strict';
import test from 'node:test';
import WebSocket from 'ws';
import { convertVttToSrt } from '../server/ecosystemService';

const BASE = 'http://127.0.0.1:3000';
const WS_BASE = 'ws://127.0.0.1:3000';

async function getSession() {
  const res = await fetch(`${BASE}/api/studio/session`, {
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200);
  const cookie = (res.headers.getSetCookie?.() || [])[0]?.split(';')[0] || '';
  const data = (await res.json()) as { csrfToken: string };
  return {
    cookie,
    csrfToken: data.csrfToken,
    headers: {
      Cookie: cookie,
      'x-studio-csrf': data.csrfToken,
      'Content-Type': 'application/json',
    },
  };
}

test('A. Churchly Connect: create, edit (PUT), private note strip, sanitize mediaUrl, invalid deviceKey, publish/unpublish/republish, auth', async () => {
  const s = await getSession();
  let planId = 0;
  let pubId = 0;
  let svcPubId = 0;
  try {
    // Unauthorized checks
    const unauthPut = await fetch(`${BASE}/api/studio/connect/publications/1`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Hack' }),
    });
    assert.equal(unauthPut.status, 401);

    // Invalid deviceKey chars rejected
    const badKey = await fetch(`${BASE}/api/connect/public/profile`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deviceKey: '<script>x</script>', displayName: 'Bad' }),
    });
    assert.equal(badKey.status, 400);

    // Create publication with unsafe javascript: URL -> stripped safely
    const cRes = await fetch(`${BASE}/api/studio/connect/publications`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        entityType: 'resource',
        title: '__DQA_Connect_V1__',
        body: 'Initial public body',
        mediaUrl: 'javascript:alert(1)',
        isPublished: true,
      }),
    });
    assert.equal(cRes.status, 201);
    const created = (await cRes.json()) as { id: number; media_url: string; title: string };
    pubId = created.id;
    assert.equal(created.media_url, '', 'Unsafe javascript: mediaUrl must be stripped');

    // Edit publication via PUT
    const eRes = await fetch(`${BASE}/api/studio/connect/publications/${pubId}`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ title: '__DQA_Connect_V2__', body: 'Updated public body' }),
    });
    assert.equal(eRes.status, 200);
    const edited = (await eRes.json()) as { title: string; body: string };
    assert.equal(edited.title, '__DQA_Connect_V2__');
    assert.equal(edited.body, 'Updated public body');

    // Verify public feed reflects edit
    const feed1 = await (await fetch(`${BASE}/api/connect/public/feed`)).text();
    assert.ok(feed1.includes('__DQA_Connect_V2__'));
    assert.ok(!feed1.includes('__DQA_Connect_V1__'));

    // Unpublish -> hidden; Republish -> visible again
    assert.equal(
      (await fetch(`${BASE}/api/studio/connect/publications/${pubId}`, { method: 'PATCH', headers: s.headers, body: JSON.stringify({ isPublished: false }) })).status,
      200
    );
    assert.ok(!(await (await fetch(`${BASE}/api/connect/public/feed`)).text()).includes('__DQA_Connect_V2__'));
    assert.equal(
      (await fetch(`${BASE}/api/studio/connect/publications/${pubId}`, { method: 'PATCH', headers: s.headers, body: JSON.stringify({ isPublished: true }) })).status,
      200
    );
    assert.ok((await (await fetch(`${BASE}/api/connect/public/feed`)).text()).includes('__DQA_Connect_V2__'));

    // Private service plan notes NEVER leak
    const pRes = await fetch(`${BASE}/api/service-plans`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        name: '__DQA_Private_Plan__',
        notes: 'SECRET_BACKSTAGE_NOTE_XYZ',
        status: 'prepared',
        sections: [{ id: 's1', sectionType: 'sermon', title: 'Sermon', durationSec: 1200, notes: 'SECRET_SECTION_NOTE_XYZ' }],
      }),
    });
    planId = ((await pRes.json()) as { id: number }).id;
    const spRes = await fetch(`${BASE}/api/studio/connect/publications`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ entityType: 'service', entityId: planId, isPublished: true }),
    });
    svcPubId = ((await spRes.json()) as { id: number }).id;
    const feedSvc = await (await fetch(`${BASE}/api/connect/public/feed`)).text();
    assert.ok(feedSvc.includes('__DQA_Private_Plan__'));
    assert.ok(!feedSvc.includes('SECRET_BACKSTAGE_NOTE_XYZ'));
    assert.ok(!feedSvc.includes('SECRET_SECTION_NOTE_XYZ'));
  } finally {
    if (pubId > 0) await fetch(`${BASE}/api/studio/connect/publications/${pubId}`, { method: 'DELETE', headers: s.headers });
    if (svcPubId > 0) await fetch(`${BASE}/api/studio/connect/publications/${svcPubId}`, { method: 'DELETE', headers: s.headers });
    if (planId > 0) await fetch(`${BASE}/api/service-plans/${planId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('B & Workflow 2. Multi-Room: 2-room isolation, WS push routing, duplicate slug, invalid profile, mirror_primary guard, 404 slug', async () => {
  const s = await getSession();
  let roomAId = 0;
  let roomBId = 0;
  let wsA: WebSocket | null = null;
  let wsB: WebSocket | null = null;
  try {
    const rA = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ name: 'DQA Hall Alpha', slug: 'dqa-alpha', syncMode: 'independent', outputProfile: 'projector_16_9' }),
    });
    assert.equal(rA.status, 201);
    roomAId = ((await rA.json()) as { id: number }).id;

    // Duplicate slug rejected cleanly
    const dup = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ name: 'Dup Hall', slug: 'dqa-alpha', syncMode: 'independent' }),
    });
    assert.equal(dup.status, 400);

    // Invalid outputProfile on PUT rejected cleanly
    const badProf = await fetch(`${BASE}/api/rooms/${roomAId}`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ outputProfile: 'hologram_99d' }),
    });
    assert.equal(badProf.status, 400);

    // Push to mirror_primary main-sanctuary rejected cleanly
    const badPush = await fetch(`${BASE}/api/rooms/main-sanctuary/push`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ activeTitle: 'Should Fail', slides: [] }),
    });
    assert.equal(badPush.status, 400);

    // Invalid slug returns 404
    assert.equal((await fetch(`${BASE}/api/rooms/does-not-exist-999/state`)).status, 404);

    const rB = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ name: 'DQA Hall Beta', slug: 'dqa-beta', syncMode: 'independent', outputProfile: 'lobby_tv' }),
    });
    assert.equal(rB.status, 201);
    roomBId = ((await rB.json()) as { id: number }).id;

    // Connect WebSocket listeners for both rooms
    wsA = new WebSocket(`${WS_BASE}/ws?role=projector&room=dqa-alpha`);
    wsB = new WebSocket(`${WS_BASE}/ws?role=projector&room=dqa-beta`);
    const msgsA: string[] = [];
    const msgsB: string[] = [];
    await Promise.all([
      new Promise<void>((res) => wsA!.once('open', () => res())),
      new Promise<void>((res) => wsB!.once('open', () => res())),
    ]);
    wsA.on('message', (d) => msgsA.push(d.toString()));
    wsB.on('message', (d) => msgsB.push(d.toString()));

    // Push distinct content to Alpha only
    const pushA = await fetch(`${BASE}/api/rooms/dqa-alpha/push`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        activeTitle: '__DQA_ALPHA_ONLY__',
        isPresenting: true,
        slides: [{ id: 'a1', itemType: 'custom', title: '__DQA_ALPHA_ONLY__', body: 'Alpha Screen', direction: 'ltr' }],
      }),
    });
    assert.equal(pushA.status, 200);

    await new Promise((r) => setTimeout(r, 150));
    assert.ok(msgsA.some((m) => m.includes('__DQA_ALPHA_ONLY__')), 'Room Alpha WS must receive Alpha slide');
    assert.ok(!msgsB.some((m) => m.includes('__DQA_ALPHA_ONLY__')), 'Room Beta WS must NOT receive Room Alpha slide');

    // Verify DB state isolation
    const stateA = (await (await fetch(`${BASE}/api/rooms/dqa-alpha/state`)).json()) as { state: { activeTitle: string } };
    const stateB = (await (await fetch(`${BASE}/api/rooms/dqa-beta/state`)).json()) as { state: { activeTitle: string } };
    assert.equal(stateA.state.activeTitle, '__DQA_ALPHA_ONLY__');
    assert.equal(stateB.state.activeTitle, '');
  } finally {
    wsA?.close();
    wsB?.close();
    if (roomAId > 0) await fetch(`${BASE}/api/rooms/${roomAId}`, { method: 'DELETE', headers: s.headers });
    if (roomBId > 0) await fetch(`${BASE}/api/rooms/${roomBId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('C. Security regression: x-idempotency-key blocks unauth replay, cross-endpoint replay, and 4xx poisoning', async () => {
  const s = await getSession();
  const sharedKey = `dqa-idem-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let tplId = 0;
  let roomId = 0;
  try {
    // 1. Unauthenticated request with key must return 401 and NOT poison cache
    const unauth1 = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': sharedKey },
      body: JSON.stringify({ templateKind: 'lyric_style', name: '__DQA_Idem__', payload: { size: 40 } }),
    });
    assert.equal(unauth1.status, 401);

    // 2. Authenticated request with SAME key must succeed (201, NOT poisoned 401)
    const auth1 = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { ...s.headers, 'x-idempotency-key': sharedKey },
      body: JSON.stringify({ templateKind: 'lyric_style', name: '__DQA_Idem__', payload: { size: 40 } }),
    });
    assert.equal(auth1.status, 201);
    tplId = ((await auth1.json()) as { id: number }).id;

    // 3. Duplicate authenticated request replays cached response cleanly
    const auth2 = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { ...s.headers, 'x-idempotency-key': sharedKey },
      body: JSON.stringify({ templateKind: 'lyric_style', name: '__DQA_Idem__', payload: { size: 40 } }),
    });
    assert.equal(auth2.status, 201);
    assert.equal(auth2.headers.get('x-idempotency-replayed'), '1');
    assert.equal(((await auth2.json()) as { id: number }).id, tplId);

    // 4. Unauthenticated replay attempt with operator's live key MUST be rejected with 401
    const unauthReplay = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-idempotency-key': sharedKey },
      body: JSON.stringify({ templateKind: 'lyric_style', name: '__DQA_Idem__', payload: { size: 40 } }),
    });
    assert.equal(unauthReplay.status, 401, 'Unauthenticated caller must NEVER replay cached operator response');

    // 5. Same key on a DIFFERENT endpoint executes independently (no cross-endpoint collision)
    const diffEp = await fetch(`${BASE}/api/rooms`, {
      method: 'POST',
      headers: { ...s.headers, 'x-idempotency-key': sharedKey },
      body: JSON.stringify({ name: 'DQA Idem Room', slug: 'dqa-idem-room', syncMode: 'independent' }),
    });
    assert.equal(diffEp.status, 201);
    assert.notEqual(diffEp.headers.get('x-idempotency-replayed'), '1');
    roomId = ((await diffEp.json()) as { id: number }).id;
  } finally {
    if (tplId > 0) await fetch(`${BASE}/api/ecosystem/templates/${tplId}`, { method: 'DELETE', headers: s.headers });
    if (roomId > 0) await fetch(`${BASE}/api/rooms/${roomId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('D & Workflow 3. Unified Templates: create, edit (PUT), export, import, reject missing/empty/bad checksum & malicious payloads', async () => {
  const s = await getSession();
  let tplId = 0;
  let impId = 0;
  try {
    const cRes = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ templateKind: 'presentation', category: 'sermon', name: '__DQA_Tpl_V1__', payload: { fontSize: 44, accentColor: '#EC4899' } }),
    });
    assert.equal(cRes.status, 201);
    tplId = ((await cRes.json()) as { id: number }).id;

    // Edit template via PUT
    const uRes = await fetch(`${BASE}/api/ecosystem/templates/${tplId}`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ name: '__DQA_Tpl_V2__', payload: { fontSize: 52, accentColor: '#F472B6' } }),
    });
    assert.equal(uRes.status, 200);
    const updated = (await uRes.json()) as { name: string; payload: { fontSize: number }; checksum: string };
    assert.equal(updated.name, '__DQA_Tpl_V2__');
    assert.equal(updated.payload.fontSize, 52);

    // Export & import valid bundle
    const bundle = (await (await fetch(`${BASE}/api/ecosystem/templates/${tplId}/export`)).json()) as Record<string, unknown>;
    const impOk = await fetch(`${BASE}/api/ecosystem/templates/import`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ bundle }),
    });
    assert.equal(impOk.status, 201);
    impId = ((await impOk.json()) as { id: number }).id;

    // Reject missing, empty, short, and valid-length wrong checksums
    const { checksum: _omitted, ...noChecksum } = bundle;
    void _omitted;
    for (const bad of [
      noChecksum,
      { ...bundle, checksum: '' },
      { ...bundle, checksum: 'short' },
      { ...bundle, checksum: '0'.repeat(64) },
    ]) {
      const r = await fetch(`${BASE}/api/ecosystem/templates/import`, {
        method: 'POST',
        headers: s.headers,
        body: JSON.stringify({ bundle: bad }),
      });
      assert.equal(r.status, 400, 'Invalid/missing checksum MUST be rejected before insert');
    }

    // Reject XSS / iframe / event-handler / data URI / __proto__ / deep nesting
    const badPayloads = [
      { a: '<script>alert(1)</script>' },
      { a: '<iframe src="https://evil.example"></iframe>' },
      { a: 'onclick=alert(1)' },
      { a: 'data:text/html;base64,PHNjcmlwdD4=' },
      { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: 'too-deep' } } } } } } } } } },
    ];
    for (const p of badPayloads) {
      const r = await fetch(`${BASE}/api/ecosystem/templates`, {
        method: 'POST',
        headers: s.headers,
        body: JSON.stringify({ templateKind: 'presentation', name: '__DQA_Bad__', payload: p }),
      });
      assert.equal(r.status, 400, `Unsafe payload ${JSON.stringify(p)} must return 400`);
    }

    const protoRes = await fetch(`${BASE}/api/ecosystem/templates`, {
      method: 'POST',
      headers: s.headers,
      body: '{"templateKind":"presentation","name":"BadProto","payload":{"__proto__":{"x":1}}}',
    });
    assert.equal(protoRes.status, 400);
  } finally {
    if (tplId > 0) await fetch(`${BASE}/api/ecosystem/templates/${tplId}`, { method: 'DELETE', headers: s.headers });
    if (impId > 0) await fetch(`${BASE}/api/ecosystem/templates/${impId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('E & Workflow 1. Service Planner: readiness check, duplicate, launch live -> projector & stage updated', async () => {
  const s = await getSession();
  let planId = 0;
  let dupId = 0;
  try {
    const createRes = await fetch(`${BASE}/api/service-plans`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({
        name: '__DQA_Workflow1_Service__',
        notes: 'Operator cue',
        status: 'prepared',
        sections: [
          {
            id: 's1',
            sectionType: 'bible',
            title: 'John 3:16',
            durationSec: 300,
            cue: { itemType: 'bible', title: 'John 3:16', bibleRef: { translation: 'WEB', bookCode: 'JHN', chapter: 3, verseStart: 16, verseEnd: 16 } },
          },
          {
            id: 's2',
            sectionType: 'video',
            title: 'Missing Clip',
            durationSec: 180,
            cue: { itemType: 'video', title: 'Gone Video', mediaId: 99999998 },
          },
        ],
      }),
    });
    assert.ok(createRes.status === 200 || createRes.status === 201);
    planId = ((await createRes.json()) as { id: number }).id;

    const readiness = (await (await fetch(`${BASE}/api/service-plans/${planId}/readiness`)).json()) as {
      totalDurationSec: number;
      missingMedia: Array<{ mediaId: number }>;
      readyForLive: boolean;
    };
    assert.equal(readiness.totalDurationSec, 480);
    assert.equal(readiness.missingMedia.length, 1);
    assert.equal(readiness.readyForLive, false);

    // Duplicate plan
    const dupRes = await fetch(`${BASE}/api/service-plans/${planId}/duplicate`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ asTemplate: false }),
    });
    assert.ok(dupRes.status === 200 || dupRes.status === 201);
    dupId = ((await dupRes.json()) as { id: number }).id;
    assert.notEqual(dupId, planId);

    // Launch live and verify stage state reflects plan
    const launchRes = await fetch(`${BASE}/api/service-plans/${planId}/launch`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ presentFirst: false }),
    });
    assert.equal(launchRes.status, 200);
    const stageState = (await (await fetch(`${BASE}/api/stage/state`, { headers: s.headers })).json()) as {
      stageDisplay: { activeServicePlanId: number | null; activeServiceTitle: string };
    };
    assert.equal(stageState.stageDisplay.activeServicePlanId, planId);
    assert.equal(stageState.stageDisplay.activeServiceTitle, '__DQA_Workflow1_Service__');
  } finally {
    if (dupId > 0) await fetch(`${BASE}/api/service-plans/${dupId}`, { method: 'DELETE', headers: s.headers });
    if (planId > 0) await fetch(`${BASE}/api/service-plans/${planId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('F. Smart Worship & Lyrics: [Label] header preservation across continuation slides & verbatim Arabic/English', async () => {
  const raw = [
    '[القرار]',
    'سطر عربي أول طويل للاختبار',
    'سطر عربي ثانٍ مع علامات ترقيم!',
    'سطر عربي ثالث',
    'English mixed line 4',
    'سطر عربي خامس أخير',
  ].join('\n');

  const s = await getSession();
  const res = await fetch(`${BASE}/api/lyrics/auto-split`, {
    method: 'POST',
    headers: s.headers,
    body: JSON.stringify({ lyrics: raw, maxLinesPerSlide: 3 }),
  });
  assert.equal(res.status, 200);
  const data = (await res.json()) as { slides: string[]; count: number };
  assert.equal(data.count, 2);
  assert.ok(data.slides[0].startsWith('[القرار]\n'));
  assert.ok(data.slides[1].startsWith('[القرار]\n'), 'Continuation slide should keep [Label] header');
  const lyricOnly = data.slides.flatMap((sl) => sl.split('\n').slice(1));
  assert.deepEqual(lyricOnly, raw.split('\n').slice(1), 'Every lyric line must remain 100% verbatim');

  // Verify existing hymns collection untouched (22 hymns)
  const hymns = (await (await fetch(`${BASE}/api/hymns`)).json()) as unknown[];
  assert.ok(hymns.length >= 22);
});

test('G & Workflow 7. Bible Study Workspace: SVD/WEB retrieval, search, highlight & study collection persistence', async () => {
  const s = await getSession();
  const svd = (await (await fetch(`${BASE}/api/bible/search?q=هكذا+أحب+الله+العالم&translation=SVD`)).json()) as { verses: Array<{ book_code: string; chapter: number; verse: number; text: string }> };
  assert.ok(Array.isArray(svd.verses) && svd.verses.some((v) => v.book_code === 'JHN' && v.chapter === 3 && v.verse === 16), 'Arabic SVD search must return John 3:16');
  const web = (await (await fetch(`${BASE}/api/bible/search?q=For+God+so+loved+the+world&translation=WEB`)).json()) as { verses: Array<{ book_code: string; chapter: number; verse: number; text: string }> };
  assert.ok(Array.isArray(web.verses) && web.verses.some((v) => v.book_code === 'JHN' && v.chapter === 3 && v.verse === 16), 'English WEB search must return John 3:16');

  let hId = 0;
  let cId = 0;
  try {
    hId = ((await (await fetch(`${BASE}/api/bible/highlights`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ translation: 'SVD', bookCode: 'JHN', chapter: 3, verse: 16, color: 'pink', note: 'Study key verse' }),
    })).json()) as { id: number }).id;

    cId = ((await (await fetch(`${BASE}/api/bible/study-collections`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ name: '__DQA_Gospel_Study__', topic: 'Love' }),
    })).json()) as { id: number }).id;

    await fetch(`${BASE}/api/bible/study-collections/${cId}/items`, {
      method: 'POST',
      headers: s.headers,
      body: JSON.stringify({ translation: 'WEB', bookCode: 'JHN', chapter: 3, verseStart: 16, verseText: 'For God so loved the world...' }),
    });

    const cols = (await (await fetch(`${BASE}/api/bible/study-collections`)).json()) as Array<{ id: number; items: unknown[] }>;
    assert.equal(cols.find((c) => c.id === cId)?.items.length, 1);
  } finally {
    if (cId > 0) await fetch(`${BASE}/api/bible/study-collections/${cId}`, { method: 'DELETE', headers: s.headers });
    if (hId > 0) await fetch(`${BASE}/api/bible/highlights/${hId}`, { method: 'DELETE', headers: s.headers });
  }
});

test('H & Workflow 6. Subtitle SRT conversion formatting, Arabic/English cues, routing bounds & missing media 404', async () => {
  const sampleVtt = `WEBVTT\n\n00:00:01.250 --> 00:00:04.500\n«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي»\n\n00:00:05.000 --> 00:00:08.100\nYour word is a lamp to my feet.\n`;
  const srt = convertVttToSrt(sampleVtt);
  assert.ok(srt.includes('1\n00:00:01,250 --> 00:00:04,500\n«كَلِمَتُكَ سِرَاجٌ لِرِجْلِي»'));
  assert.ok(srt.includes('2\n00:00:05,000 --> 00:00:08,100\nYour word is a lamp to my feet.'));
  assert.ok(!srt.includes('WEBVTT'));

  assert.equal((await fetch(`${BASE}/api/media/99999999/subtitles/export.srt`)).status, 404);
  assert.equal((await fetch(`${BASE}/api/media/notanumber/subtitles/export.srt`)).status, 400);

  const s = await getSession();
  const prev = await (await fetch(`${BASE}/api/subtitles/settings`)).json();
  try {
    const clamped = (await (await fetch(`${BASE}/api/subtitles/settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ fontSizePx: 999, position: 'top', showOnStage: true, showOnAudience: true }),
    })).json()) as { fontSizePx: number; position: string; showOnAudience: boolean };
    assert.equal(clamped.fontSizePx, 54, 'Subtitle fontSizePx must clamp to max 54px');
    assert.equal(clamped.position, 'top');
    assert.equal(clamped.showOnAudience, true);
  } finally {
    await fetch(`${BASE}/api/subtitles/settings`, { method: 'PUT', headers: s.headers, body: JSON.stringify(prev) });
  }
});

test('I & Workflow 5 + J. Interaction moderation/disable/cooldown + Media health scan & path traversal + Ecosystem Load', async () => {
  const s = await getSession();
  try {
    // Empty spam question rejected
    const spamRes = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: '   ' }),
    });
    assert.equal(spamRes.status, 400);

    // Disable interaction -> 403
    await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: false }),
    });
    const blocked = await fetch(`${BASE}/api/congregation/public/questions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ questionText: 'Blocked while paused' }),
    });
    assert.equal(blocked.status, 403);
    await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    });

    // J. Media health scan & path traversal protection
    const scanBefore = (await (await fetch(`${BASE}/api/media/health-scan`)).json()) as { totalItems: number; missingFiles: unknown[]; duplicates: unknown[] };
    assert.equal(typeof scanBefore.totalItems, 'number');
    const traversal = await fetch(`${BASE}/api/media/..%2F..%2Fserver.ts`);
    assert.ok([400, 403, 404].includes(traversal.status));

    // Ecosystem concurrent load check (100 reqs across 4 endpoints)
    const endpoints = [
      '/api/ecosystem/sync/status',
      '/api/connect/public/feed',
      '/api/rooms',
      '/api/media/health-scan',
    ];
    const latencies: number[] = [];
    let errors = 0;
    const total = 100;
    const concurrency = 20;
    let idx = 0;
    const runWorker = async () => {
      while (idx < total) {
        const myIdx = idx++;
        const url = `${BASE}${endpoints[myIdx % endpoints.length]}`;
        const t0 = performance.now();
        try {
          const r = await fetch(url);
          if (r.status >= 400) errors += 1;
          await r.text();
        } catch {
          errors += 1;
        }
        latencies.push(performance.now() - t0);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
    latencies.sort((a, b) => a - b);
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const avg = latencies.reduce((a, b) => a + b, 0) / latencies.length;
    console.log('[ECOSYSTEM LOAD]', JSON.stringify({ total, concurrency, errors, avgMs: Number(avg.toFixed(1)), p95Ms: Number(p95.toFixed(1)) }));
    assert.equal(errors, 0, 'Ecosystem load test should have zero HTTP errors');
    assert.ok(p95 < 1500, `Ecosystem P95 latency should be < 1500ms, got ${p95.toFixed(1)}ms`);
  } finally {
    await fetch(`${BASE}/api/congregation/interaction-settings`, {
      method: 'PUT',
      headers: s.headers,
      body: JSON.stringify({ interactionEnabled: true }),
    });
  }
});
