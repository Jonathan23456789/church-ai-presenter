import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CALIBRATION } from '../server/deviceReliabilityService';

const BASE = 'http://127.0.0.1:3000';

async function getOperatorHeaders(): Promise<Record<string, string>> {
  const res = await fetch(`${BASE}/api/studio/session`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  const data = (await res.json()) as { csrfToken?: string };
  const setCookie = res.headers.get('set-cookie');
  const cookie = setCookie ? setCookie.split(';')[0] : '';
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (data.csrfToken) headers['x-studio-csrf'] = data.csrfToken;
  if (cookie) headers['Cookie'] = cookie;
  return headers;
}

test('Projector DEFAULT_CALIBRATION has marginPct === 0 for edge-to-edge fullscreen', () => {
  assert.equal(DEFAULT_CALIBRATION.marginPct, 0);
  assert.equal(DEFAULT_CALIBRATION.scalePct, 100);
});

test('Research API exposes 9 methods, 11 traditions, curated JHN 3 entries, and honest empty OBA 1 state', async () => {
  const [mRes, tRes, jhnRes, obaRes] = await Promise.all([
    fetch(`${BASE}/api/bible/research/methods`),
    fetch(`${BASE}/api/bible/research/traditions`),
    fetch(`${BASE}/api/bible/research/passage?book=JHN&chapter=3&verseStart=16&verseEnd=16`),
    fetch(`${BASE}/api/bible/research/passage?book=OBA&chapter=1&verseStart=1&verseEnd=1`),
  ]);

  assert.equal(mRes.status, 200);
  const methods = (await mRes.json()) as Array<{ slug: string }>;
  assert.equal(methods.length, 9);

  assert.equal(tRes.status, 200);
  const traditions = (await tRes.json()) as Array<{ slug: string }>;
  assert.equal(traditions.length, 11);

  assert.equal(jhnRes.status, 200);
  const jhnBundle = (await jhnRes.json()) as {
    coverageStatus: string;
    entries: Array<{ is_scripture: boolean; is_patristic: boolean; category: string }>;
  };
  assert.equal(jhnBundle.coverageStatus, 'curated');
  assert.ok(jhnBundle.entries.length >= 3);
  assert.ok(jhnBundle.entries.every((e) => e.is_scripture === false));
  assert.ok(jhnBundle.entries.some((e) => e.is_patristic));
  assert.ok(jhnBundle.entries.some((e) => e.category === 'difference'));

  assert.equal(obaRes.status, 200);
  const obaBundle = (await obaRes.json()) as { coverageStatus: string; entries: unknown[] };
  assert.equal(obaBundle.coverageStatus, 'none');
  assert.equal(obaBundle.entries.length, 0);
});

test('Reading Plans CRUD supports custom objectives, update, delete, and protects built-in plans', async () => {
  const headers = await getOperatorHeaders();

  // Create custom plan
  const createRes = await fetch(`${BASE}/api/bible/reading-plans`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title_en: 'QA Ecosystem Plan',
      title_ar: 'خطة اختبار',
      description_en: 'Temporary test plan',
      description_ar: 'خطة مؤقتة',
      objectives_en: 'Test objectives persistence',
      objectives_ar: 'اختبار حفظ الأهداف',
      cadence: 'weekly',
      entries: [
        {
          book_code: 'GEN',
          chapter_start: 1,
          chapter_end: 2,
          verse_start: 1,
          verse_end: 0,
          title_en: 'Genesis 1-2',
          title_ar: 'التكوين ١-٢',
        },
      ],
    }),
  });
  assert.equal(createRes.status, 201);
  const created = (await createRes.json()) as { id: number; objectives_en?: string; entries: unknown[] };
  assert.ok(created.id > 0);
  assert.equal(created.objectives_en, 'Test objectives persistence');
  assert.equal(created.entries.length, 1);

  try {
    // Update custom plan
    const updateRes = await fetch(`${BASE}/api/bible/reading-plans/${created.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        title_en: 'QA Ecosystem Plan Updated',
        objectives_en: 'Updated objective',
        cadence: 'daily',
      }),
    });
    assert.equal(updateRes.status, 200);
    const updated = (await updateRes.json()) as { title_en: string; objectives_en: string; cadence: string };
    assert.equal(updated.title_en, 'QA Ecosystem Plan Updated');
    assert.equal(updated.objectives_en, 'Updated objective');
    assert.equal(updated.cadence, 'daily');
  } finally {
    // Delete custom plan
    const delRes = await fetch(`${BASE}/api/bible/reading-plans/${created.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.equal(delRes.status, 200);
  }

  // Attempting to delete a built-in plan must fail safely
  const listRes = await fetch(`${BASE}/api/bible/reading-plans`);
  const allPlans = (await listRes.json()) as Array<{ id: number; is_custom: boolean }>;
  const builtIn = allPlans.find((p) => !p.is_custom);
  if (builtIn) {
    const denyRes = await fetch(`${BASE}/api/bible/reading-plans/${builtIn.id}`, {
      method: 'DELETE',
      headers,
    });
    assert.ok(denyRes.status >= 400);
  }
});

test('Study Sessions support unlinked creation, attaching/changing/removing Bible links, multi-passage, and safe slide preview', async () => {
  const headers = await getOperatorHeaders();

  // Create unlinked general session
  const createRes = await fetch(`${BASE}/api/bible/study-sessions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      title: 'QA Unlinked Session',
      topic: 'Prayer',
      isLinked: false,
      bookCode: '',
      chapter: 0,
      verseStart: 0,
      verseEnd: 0,
      translation: 'WEB',
      generalNotes: 'General notes without mandatory Bible link.',
    }),
  });
  assert.equal(createRes.status, 201);
  const session = (await createRes.json()) as {
    id: number;
    is_linked: boolean;
    book_code: string;
    linked_passages: unknown[];
  };
  assert.equal(session.is_linked, false);
  assert.equal(session.book_code, '');

  try {
    // Attach primary + extra passages
    const linkRes = await fetch(`${BASE}/api/bible/study-sessions/${session.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        isLinked: true,
        bookCode: 'JHN',
        chapter: 3,
        verseStart: 16,
        verseEnd: 17,
        linkedPassages: [
          {
            id: 'lp-qa-1',
            book_code: 'ROM',
            chapter: 8,
            verse_start: 1,
            verse_end: 2,
            translation: 'WEB',
            label: 'Romans 8:1-2',
          },
        ],
      }),
    });
    assert.equal(linkRes.status, 200);
    const linked = (await linkRes.json()) as {
      is_linked: boolean;
      book_code: string;
      linked_passages: Array<{ book_code: string }>;
    };
    assert.equal(linked.is_linked, true);
    assert.equal(linked.book_code, 'JHN');
    assert.equal(linked.linked_passages.length, 1);

    // Send to Preview (must succeed without 500)
    const sendRes = await fetch(`${BASE}/api/bible/study-sessions/${session.id}/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ target: 'preview', lang: 'en', includeNotes: true, includeOutline: true }),
    });
    assert.equal(sendRes.status, 200);

    // Unlink again cleanly
    const unlinkRes = await fetch(`${BASE}/api/bible/study-sessions/${session.id}`, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        isLinked: false,
        bookCode: '',
        chapter: 0,
        verseStart: 0,
        verseEnd: 0,
        linkedPassages: [],
      }),
    });
    assert.equal(unlinkRes.status, 200);
    const unlinked = (await unlinkRes.json()) as { is_linked: boolean; linked_passages: unknown[] };
    assert.equal(unlinked.is_linked, false);
    assert.equal(unlinked.linked_passages.length, 0);

    // Preview on unlinked session must also succeed safely
    const sendUnlinkedRes = await fetch(`${BASE}/api/bible/study-sessions/${session.id}/send`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ target: 'preview', lang: 'en', includeNotes: true, includeOutline: true }),
    });
    assert.equal(sendUnlinkedRes.status, 200);
  } finally {
    await fetch(`${BASE}/api/bible/study-sessions/${session.id}`, {
      method: 'DELETE',
      headers,
    });
  }
});

test('AI Study Assistant uses method/tradition context locally and refuses cloud without explicit opt-in', async () => {
  const headers = await getOperatorHeaders();

  // Local query with method & tradition context
  const localRes = await fetch(`${BASE}/api/bible/study-assistant`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: 'Explain John 3:16 with patristic and historical insights',
      bookCode: 'JHN',
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      translation: 'WEB',
      lang: 'en',
      providerMode: 'local',
      explicitCloudOptIn: false,
      methodSlug: 'typological',
      traditionSlug: 'oriental_orthodox',
      conversationSummary: 'Q: What is the context of Nicodemus?\nA: Night conversation in Jerusalem.',
    }),
  });
  assert.equal(localRes.status, 200);
  const localData = (await localRes.json()) as {
    providerUsed: string;
    verifiedRefsOnly: boolean;
    activeContext?: { methodSlug?: string; traditionSlug?: string };
    scripturePassages: Array<{ text: string }>;
    aiAnalysis: { interpretivePerspectives?: unknown[]; sources?: unknown[] };
  };
  assert.equal(localData.providerUsed, 'local');
  assert.equal(localData.verifiedRefsOnly, true);
  assert.equal(localData.activeContext?.methodSlug, 'typological');
  assert.equal(localData.activeContext?.traditionSlug, 'oriental_orthodox');
  assert.ok(localData.scripturePassages.length >= 1);
  // Honest coverage: JHN 3 has 0 typological/oriental_orthodox entries, so do not silently substitute unrelated entries.
  assert.equal((localData.aiAnalysis.interpretivePerspectives || []).length, 0);

  // Matching lens: JHN 3 has canonical + eastern_orthodox curated entries.
  const matchedRes = await fetch(`${BASE}/api/bible/study-assistant`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: 'Explain John 3:16 in Orthodox canonical perspective',
      bookCode: 'JHN',
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      translation: 'WEB',
      lang: 'en',
      providerMode: 'local',
      explicitCloudOptIn: false,
      methodSlug: 'canonical',
      traditionSlug: 'eastern_orthodox',
    }),
  });
  assert.equal(matchedRes.status, 200);
  const matchedData = (await matchedRes.json()) as typeof localData;
  assert.equal(matchedData.activeContext?.methodSlug, 'canonical');
  assert.equal(matchedData.activeContext?.traditionSlug, 'eastern_orthodox');
  assert.ok((matchedData.aiAnalysis.interpretivePerspectives || []).length >= 1);
  assert.ok((matchedData.aiAnalysis.sources || []).length >= 1);

  // Cloud mode WITHOUT explicit opt-in must be rejected (no silent fallback)
  const cloudDenyRes = await fetch(`${BASE}/api/bible/study-assistant`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      query: 'Analyze John 3:16',
      bookCode: 'JHN',
      chapter: 3,
      verseStart: 16,
      verseEnd: 16,
      translation: 'WEB',
      lang: 'en',
      providerMode: 'gemini',
      explicitCloudOptIn: false,
    }),
  });
  assert.equal(cloudDenyRes.status, 403);
});
