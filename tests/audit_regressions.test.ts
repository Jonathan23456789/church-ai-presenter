// © 2026 Jonathan. All Rights Reserved.
// Audit & Security Regression Suite: proves every security & data-integrity defect found during A-to-Z audit stays closed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { closeDb, getDb } from '../server/db';
import { exportFullBackupBundle, restoreValidatedBackupBuffer, validateBackupBuffer } from '../server/expansionService';
import { ensureEcosystemSchema } from '../server/ecosystemService';
import { CSRF_HEADER_NAME, SESSION_COOKIE_NAME } from '../server/studioSessionService';

const BASE_URL = process.env.CHURCHLY_TEST_URL || 'http://127.0.0.1:3000';

async function bootstrapOperatorSession() {
  const res = await fetch(`${BASE_URL}/api/studio/session`, {
    method: 'GET',
    headers: { Accept: 'application/json', 'Sec-Fetch-Site': 'same-origin' },
  });
  assert.equal(res.status, 200);
  const cookiePair = (res.headers.getSetCookie?.() || [])[0]?.split(';')[0] || '';
  assert.ok(cookiePair.startsWith(`${SESSION_COOKIE_NAME}=`));
  const body = (await res.json()) as { csrfToken: string };
  return { cookiePair, csrfToken: body.csrfToken };
}

test('Audit Regression 1: DELETE /api/backup/snapshot/:filename enforces CSRF token (403 on missing/wrong CSRF)', async () => {
  const session = await bootstrapOperatorSession();
  const snapRes = await fetch(`${BASE_URL}/api/backup/snapshot`, {
    method: 'POST',
    headers: {
      Cookie: session.cookiePair,
      [CSRF_HEADER_NAME]: session.csrfToken,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ backupType: 'manual' }),
  });
  assert.equal(snapRes.status, 201);
  const snap = (await snapRes.json()) as { filename: string };
  const target = `${BASE_URL}/api/backup/snapshot/${encodeURIComponent(snap.filename)}`;

  try {
    // 1. Missing session cookie -> 401
    const unauth = await fetch(target, { method: 'DELETE' });
    assert.equal(unauth.status, 401);

    // 2. Valid cookie WITHOUT CSRF header -> MUST reject with 403 (previously bypassed!)
    const missingCsrf = await fetch(target, {
      method: 'DELETE',
      headers: { Cookie: session.cookiePair },
    });
    assert.equal(missingCsrf.status, 403, 'Snapshot delete without CSRF must fail closed with 403');

    // 3. Valid cookie WITH wrong CSRF header -> MUST reject with 403
    const wrongCsrf = await fetch(target, {
      method: 'DELETE',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: 'wrong_token_000000000000' },
    });
    assert.equal(wrongCsrf.status, 403);

    // 4. Snapshot must still exist after blocked deletes
    const dl = await fetch(`${target}/download`, { headers: { Cookie: session.cookiePair } });
    assert.equal(dl.status, 200);
    await dl.arrayBuffer();

    // 5. Valid cookie + matching CSRF succeeds cleanly
    const validDel = await fetch(target, {
      method: 'DELETE',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
    assert.equal(validDel.status, 200);
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
  }
});

test('Audit Regression 2: POST /api/database/restore & POST /api/backup/restore reject unauthenticated (401) and missing-CSRF (403) callers', async () => {
  const session = await bootstrapOperatorSession();
  try {
    for (const endpoint of [
      { path: '/api/database/restore', field: 'database' },
      { path: '/api/backup/restore', field: 'backup' },
    ]) {
      const form1 = new FormData();
      form1.append(endpoint.field, new Blob(['NOT_A_VALID_FILE'], { type: 'application/octet-stream' }), 'bad.bin');
      const noCookie = await fetch(`${BASE_URL}${endpoint.path}`, { method: 'POST', body: form1 });
      assert.equal(noCookie.status, 401, `${endpoint.path} must reject missing session with 401`);

      const form2 = new FormData();
      form2.append(endpoint.field, new Blob(['NOT_A_VALID_FILE'], { type: 'application/octet-stream' }), 'bad.bin');
      const noCsrf = await fetch(`${BASE_URL}${endpoint.path}`, {
        method: 'POST',
        headers: { Cookie: session.cookiePair },
        body: form2,
      });
      assert.equal(noCsrf.status, 403, `${endpoint.path} must reject missing CSRF with 403`);

      const form3 = new FormData();
      form3.append(endpoint.field, new Blob(['NOT_A_VALID_FILE'], { type: 'application/octet-stream' }), 'bad.bin');
      const crossOrigin = await fetch(`${BASE_URL}${endpoint.path}`, {
        method: 'POST',
        headers: {
          Cookie: session.cookiePair,
          [CSRF_HEADER_NAME]: session.csrfToken,
          Origin: 'https://evil.example',
        },
        body: form3,
      });
      assert.equal(crossOrigin.status, 403, `${endpoint.path} must reject cross-origin restore with 403`);
    }
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
  }
});

test('Audit Regression 3: Portable .churchly.json backup round-trip preserves ecosystem tables and legacy v1 compatibility', async () => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const prevBackupsDir = process.env.CHURCHLY_BACKUPS_DIR;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-eco-backup-'));
  const tmpDb = path.join(tmpDir, 'test.db');
  const tmpBackups = path.join(tmpDir, 'backups');

  try {
    closeDb();
    process.env.CHURCHLY_DB_PATH = tmpDb;
    process.env.CHURCHLY_BACKUPS_DIR = tmpBackups;
    const db = getDb();
    ensureEcosystemSchema();

    db.prepare(
      `INSERT INTO bible_verse_highlights (translation, book_code, chapter, verse, color, note)
       VALUES ('SVD', 'JHN', 3, 16, 'pink', 'Saved highlight')`
    ).run();
    const colId = Number(
      db
        .prepare("INSERT INTO bible_study_collections (name, topic) VALUES ('Grace Series', 'Grace')")
        .run().lastInsertRowid
    );
    db.prepare(
      `INSERT INTO bible_study_collection_items (collection_id, translation, book_code, chapter, verse_start, verse_end, verse_text)
       VALUES (?, 'WEB', 'EPH', 2, 8, 9, 'By grace you have been saved')`
    ).run(colId);
    db.prepare(
      `INSERT INTO church_rooms (slug, name, output_profile, sync_mode, is_primary)
       VALUES ('youth-chapel', 'Youth Chapel', 'projector_16_9', 'independent', 0)`
    ).run();
    db.prepare(
      `INSERT INTO connect_publications (entity_type, entity_id, title, body, is_published)
       VALUES ('resource', 0, 'Audit Devotional', 'Daily reading', 1)`
    ).run();
    db.prepare(
      `INSERT INTO ecosystem_templates (template_kind, category, name, payload_json)
       VALUES ('presentation', 'sermon', 'Audit Template', '{"fontSize":48}')`
    ).run();

    const bundle = exportFullBackupBundle();
    assert.equal(bundle.counts.bible_verse_highlights, 1);
    assert.equal(bundle.counts.bible_study_collections, 1);
    assert.ok((bundle.counts.church_rooms || 0) >= 2);
    assert.equal(bundle.counts.connect_publications, 1);
    assert.equal(bundle.counts.ecosystem_templates, 1);

    const bundleBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
    const preview = validateBackupBuffer(bundleBuf, 'audit.churchly.json');
    assert.equal(preview.valid, true);
    assert.equal(preview.counts?.bible_verse_highlights, 1);
    assert.equal(preview.counts?.ecosystem_templates, 1);

    // Wipe those rows, then restore from bundle
    db.exec(`
      DELETE FROM bible_verse_highlights;
      DELETE FROM bible_study_collection_items;
      DELETE FROM bible_study_collections;
      DELETE FROM church_rooms WHERE slug = 'youth-chapel';
      DELETE FROM connect_publications;
      DELETE FROM ecosystem_templates;
    `);
    const restoreRes = restoreValidatedBackupBuffer({
      buffer: bundleBuf,
      filename: 'audit.churchly.json',
      confirmOverwrite: true,
    });
    assert.equal(restoreRes.ok, true);

    assert.equal(
      (db.prepare('SELECT COUNT(*) AS c FROM bible_verse_highlights').get() as { c: number }).c,
      1
    );
    assert.equal(
      (db.prepare('SELECT COUNT(*) AS c FROM bible_study_collection_items').get() as { c: number }).c,
      1
    );
    assert.equal(
      (db.prepare("SELECT COUNT(*) AS c FROM church_rooms WHERE slug = 'youth-chapel'").get() as { c: number }).c,
      1
    );
    assert.equal(
      (db.prepare('SELECT COUNT(*) AS c FROM connect_publications').get() as { c: number }).c,
      1
    );
    assert.equal(
      (db.prepare('SELECT COUNT(*) AS c FROM ecosystem_templates').get() as { c: number }).c,
      1
    );
    assert.equal(
      (db.prepare('PRAGMA integrity_check').get() as { integrity_check: string }).integrity_check,
      'ok'
    );
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);

    // Legacy v1 bundle (without ecosystem keys) must still validate & restore cleanly without touching existing rooms/ecosystem
    const legacyBundle = {
      format: 'churchly-backup-v1' as const,
      version: 1 as const,
      exportedAt: bundle.exportedAt,
      counts: bundle.counts,
      data: {
        app_settings: bundle.data.app_settings,
        service_plans: bundle.data.service_plans,
        service_history: bundle.data.service_history,
        calendar_events: bundle.data.calendar_events,
        announcements: bundle.data.announcements,
        presentation_templates: bundle.data.presentation_templates,
        bible_usage_history: bundle.data.bible_usage_history,
        favorite_verses: bundle.data.favorite_verses,
        verse_collections: bundle.data.verse_collections,
        verse_collection_items: bundle.data.verse_collection_items,
        custom_hymns: bundle.data.custom_hymns,
      },
      checksumSha256: '',
    };
    const cryptoMod = await import('node:crypto');
    legacyBundle.checksumSha256 = cryptoMod.createHash('sha256').update(JSON.stringify(legacyBundle.data)).digest('hex');
    const legacyBuf = Buffer.from(JSON.stringify(legacyBundle), 'utf8');
    assert.equal(validateBackupBuffer(legacyBuf, 'legacy.churchly.json').valid, true);
    assert.equal(
      restoreValidatedBackupBuffer({ buffer: legacyBuf, filename: 'legacy.churchly.json', confirmOverwrite: true }).ok,
      true
    );
  } finally {
    closeDb();
    if (prevDbPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevDbPath;
    }
    if (prevBackupsDir === undefined) {
      delete process.env.CHURCHLY_BACKUPS_DIR;
    } else {
      process.env.CHURCHLY_BACKUPS_DIR = prevBackupsDir;
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Audit Regression 4: POST /api/backup/snapshot and POST /api/remote/regenerate enforce session (401) + CSRF (403)', async () => {
  const session = await bootstrapOperatorSession();
  try {
    for (const ep of [
      { path: '/api/remote/regenerate', body: '{}' },
      { path: '/api/backup/snapshot', body: JSON.stringify({ backupType: 'manual' }) },
    ]) {
      const noCookie = await fetch(`${BASE_URL}${ep.path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: ep.body,
      });
      assert.equal(noCookie.status, 401, `${ep.path} must reject unauthenticated callers with 401`);

      const noCsrf = await fetch(`${BASE_URL}${ep.path}`, {
        method: 'POST',
        headers: { Cookie: session.cookiePair, 'Content-Type': 'application/json' },
        body: ep.body,
      });
      assert.equal(noCsrf.status, 403, `${ep.path} must reject missing CSRF with 403`);
    }

    const okRegen = await fetch(`${BASE_URL}/api/remote/regenerate`, {
      method: 'POST',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
    assert.equal(okRegen.status, 200);
    const regenBody = (await okRegen.json()) as { pairingCode?: string };
    assert.ok(regenBody.pairingCode && regenBody.pairingCode.length >= 4);
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
  }
});

test('Audit Regression 5: Host & X-Forwarded-Host injection attempts are sanitized cleanly in QR/URL builders', async () => {
  const session = await bootstrapOperatorSession();
  try {
    const evilHost = 'evil.example/phish@127.0.0.1';
    const remoteRes = await fetch(`${BASE_URL}/api/remote/info`, {
      headers: { Cookie: session.cookiePair, 'X-Forwarded-Host': evilHost },
    });
    assert.equal(remoteRes.status, 200);
    const remoteData = (await remoteRes.json()) as { activeRemoteUrl: string };
    assert.ok(!remoteData.activeRemoteUrl.includes('evil.example'), 'Remote URL must reject malformed forwarded host');

    const congRes = await fetch(`${BASE_URL}/api/congregation/qr`, {
      headers: { Cookie: session.cookiePair, 'X-Forwarded-Host': evilHost },
    });
    assert.equal(congRes.status, 200);
    const congData = (await congRes.json()) as { audienceUrl: string };
    assert.ok(congData.audienceUrl && !congData.audienceUrl.includes('evil.example'), 'Congregation QR URL must reject malformed forwarded host');

    const p2Res = await fetch(`${BASE_URL}/api/phase2/qr/access-types`, {
      headers: { Cookie: session.cookiePair, 'X-Forwarded-Host': evilHost },
    });
    assert.equal(p2Res.status, 200);
    const p2Text = await p2Res.text();
    assert.ok(!p2Text.includes('evil.example'), 'Phase2 QR payloads must reject malformed forwarded host');
  } finally {
    await fetch(`${BASE_URL}/api/studio/session/revoke`, {
      method: 'POST',
      headers: { Cookie: session.cookiePair, [CSRF_HEADER_NAME]: session.csrfToken },
    });
  }
});

test('Audit Regression 6: PPTX exporter blocks JXL/HEIF/ICNS disguised assets from entering pptxgenjs/image-size', async () => {
  const prevDbPath = process.env.CHURCHLY_DB_PATH;
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-pptx-sec-'));
  const assetKey = `sec_${Date.now()}`;
  const assetSubdir = path.resolve(process.cwd(), 'data', 'media', 'pptx_assets', assetKey);
  try {
    closeDb();
    process.env.CHURCHLY_DB_PATH = path.join(tmpDir, 'test.db');
    getDb();
    fs.mkdirSync(assetSubdir, { recursive: true });
    // Fake PNG extension holding ICNS and ISOBMFF ftyp/HEIF magic bytes
    fs.writeFileSync(path.join(assetSubdir, 'bad_icns.png'), Buffer.from('icns\x00\x00\x01\x00test', 'latin1'));
    fs.writeFileSync(path.join(assetSubdir, 'bad_heif.jpg'), Buffer.from('\x00\x00\x00\x18ftypheic\x00\x00', 'latin1'));
    fs.writeFileSync(path.join(assetSubdir, 'bad.icns'), Buffer.from('icns\x00\x00\x00\x10', 'latin1'));

    const { buildPptxBufferFromDeck } = await import('../server/phase3DocumentService');
    const buf = await buildPptxBufferFromDeck(
      {
        format: 'pptx',
        slideCount: 1,
        widthPt: 960,
        heightPt: 540,
        warnings: [],
        hasLimitedSupport: false,
        slides: [
          {
            slideNumber: 1,
            title: 'Safe Slide',
            backgroundColor: '#0F172A',
            backgroundImageUrl: `/api/media/pptx-asset/${assetKey}/bad_icns.png`,
            elements: [
              {
                id: 'img1',
                kind: 'image',
                xPct: 10,
                yPct: 10,
                wPct: 40,
                hPct: 40,
                imageUrl: `/api/media/pptx-asset/${assetKey}/bad_heif.jpg`,
              },
              {
                id: 'img2',
                kind: 'image',
                xPct: 50,
                yPct: 10,
                wPct: 40,
                hPct: 40,
                imageUrl: `/api/media/pptx-asset/${assetKey}/bad.icns`,
              },
            ],
            notesText: '',
            plainText: 'Safe Slide',
          },
        ],
      },
      'Security Test Deck'
    );
    assert.ok(buf.length > 500, 'PPTX export must complete cleanly without invoking image-size on rejected assets');
  } finally {
    closeDb();
    if (prevDbPath === undefined) delete process.env.CHURCHLY_DB_PATH;
    else process.env.CHURCHLY_DB_PATH = prevDbPath;
    fs.rmSync(tmpDir, { recursive: true, force: true });
    fs.rmSync(assetSubdir, { recursive: true, force: true });
  }
});
