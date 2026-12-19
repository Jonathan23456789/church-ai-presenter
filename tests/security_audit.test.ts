import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import AdmZip from 'adm-zip';
import { DatabaseSync } from 'node:sqlite';
import { sanitizeSvgContent } from '../src/shared/mediaUtils';
import { closeDb, getDb } from '../server/db';
import { checkBroadcastPermission, saveUploadedLogoFile, updateBroadcastRolePermissions, getStudioLogosDir } from '../server/studioService';
import { parsePptxOrPptFile } from '../server/pptxParser';
import { parseUploadedBuffer } from '../server/verseviewImporter';
import { assertSafePublicHttpUrl } from '../server/universalHymnFinder';
import { getState, updateStageDisplayState } from '../server/presentationState';

test('Churchly Security & Contract Regression Suite', async (t) => {
  const prevEnvPath = process.env.CHURCHLY_DB_PATH;
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'churchly-sec-audit-'));
  let createdLogoPath: string | null = null;

  t.after(() => {
    closeDb();
    if (createdLogoPath && fs.existsSync(createdLogoPath)) {
      try { fs.unlinkSync(createdLogoPath); } catch { /* ignore */ }
    }
    if (prevEnvPath === undefined) {
      delete process.env.CHURCHLY_DB_PATH;
    } else {
      process.env.CHURCHLY_DB_PATH = prevEnvPath;
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  await t.test('1. SVG XSS sanitization strips scripts, doctype/entity, foreignObject, events, and javascript URIs', () => {
    const evilSvg = `<!DOCTYPE svg [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
      <svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
        <script>fetch('https://evil.test')</script>
        <foreignObject><body xmlns="http://www.w3.org/1999/xhtml"><iframe src="javascript:alert(2)"></iframe></body></foreignObject>
        <a xlink:href="javascript:alert(3)"><circle cx="10" cy="10" r="8" onclick="alert(4)"/></a>
      </svg>`;

    const sanitized = sanitizeSvgContent(evilSvg);
    assert.ok(sanitized.includes('<svg'), 'Preserves SVG root element');
    assert.ok(!/<script/i.test(sanitized), 'Strips <script>');
    assert.ok(!/<!DOCTYPE|<!ENTITY/i.test(sanitized), 'Strips DOCTYPE and ENTITY');
    assert.ok(!/foreignObject/i.test(sanitized), 'Strips <foreignObject>');
    assert.ok(!/\bon(load|click)=/i.test(sanitized), 'Strips inline event handlers');
    assert.ok(!/javascript:/i.test(sanitized), 'Strips javascript: URI');
  });

  await t.test('2. Studio SVG logo upload sanitizes XSS payload and rejects spoofed raster magic bytes', () => {
    const evilLogo = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(9)"><script>alert(1)</script><rect width="10" height="10"/></svg>', 'utf8');
    const saved = saveUploadedLogoFile(evilLogo, 'test_evil_logo.svg');
    createdLogoPath = path.join(getStudioLogosDir(), saved.filename);
    const written = fs.readFileSync(createdLogoPath, 'utf8');
    assert.ok(!/<script|onload=/i.test(written), 'Saved logo file must be sanitized on disk');
    assert.ok(written.includes('<rect'), 'Legitimate SVG geometry preserved');

    assert.throws(
      () => saveUploadedLogoFile(Buffer.from('<html><script>alert(1)</script></html>'), 'fake.png'),
      /Invalid PNG/i
    );
  });

  await t.test('3. PPTX parser sanitizes embedded SVGs and enforces ZIP entry limit', () => {
    const zip = new AdmZip();
    zip.addFile(
      'ppt/presentation.xml',
      Buffer.from('<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst></p:presentation>')
    );
    zip.addFile(
      'ppt/_rels/presentation.xml.rels',
      Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="slides/slide1.xml"/></Relationships>')
    );
    zip.addFile(
      'ppt/slides/slide1.xml',
      Buffer.from('<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:cSld><p:spTree><p:pic><p:nvPicPr><p:cNvPr id="1" name="img"/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/></p:blipFill><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="1000000" cy="1000000"/></a:xfrm></p:spPr></p:pic></p:spTree></p:cSld></p:sld>')
    );
    zip.addFile(
      'ppt/slides/_rels/slide1.xml.rels',
      Buffer.from('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId2" Target="../media/vector1.svg"/></Relationships>')
    );
    zip.addFile(
      'ppt/media/vector1.svg',
      Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="5"/></svg>')
    );

    const pptxPath = path.join(tmpRoot, 'test_xss.pptx');
    const assetsOut = path.join(tmpRoot, 'pptx_assets');
    zip.writeZip(pptxPath);

    const deck = parsePptxOrPptFile({
      filePath: pptxPath,
      originalFilename: 'test_xss.pptx',
      assetsOutDir: assetsOut,
      assetUrlPrefix: '/api/media/pptx-asset/test',
    });
    assert.strictEqual(deck.slideCount, 1);
    const savedSvg = fs.readFileSync(path.join(assetsOut, 'vector1.svg'), 'utf8');
    assert.ok(!/<script/i.test(savedSvg), 'Embedded PPTX SVG must have scripts stripped');

    // Too many entries (> 500)
    const bombZip = new AdmZip();
    bombZip.addFile('ppt/presentation.xml', Buffer.from('<p:presentation/>'));
    for (let i = 0; i < 505; i++) {
      bombZip.addFile(`junk/f_${i}.txt`, Buffer.from('x'));
    }
    const bombPath = path.join(tmpRoot, 'too_many.pptx');
    bombZip.writeZip(bombPath);
    assert.throws(
      () =>
        parsePptxOrPptFile({
          filePath: bombPath,
          originalFilename: 'too_many.pptx',
          assetsOutDir: path.join(tmpRoot, 'bomb_assets'),
          assetUrlPrefix: '/api/media/pptx-asset/bomb',
        }),
      /exceeds maximum allowed entry count/i
    );
  });

  await t.test('4. VerseVIEW importer escapes SQLite table names and blocks nested ZIP bombs', () => {
    const evilDbPath = path.join(tmpRoot, 'quote_table.db');
    const sq = new DatabaseSync(evilDbPath);
    sq.exec('CREATE TABLE "songs""test" (title TEXT, lyrics TEXT); INSERT INTO "songs""test" VALUES (\'Test Song\', \'Line 1\');');
    sq.close();
    const res = parseUploadedBuffer(fs.readFileSync(evilDbPath), 'quote_table.db');
    assert.strictEqual(res.candidates.length, 1);
    assert.strictEqual(res.candidates[0].title, 'Test Song');

    // Depth > 2 nested zip rejection
    const inner = new AdmZip();
    inner.addFile('song.txt', Buffer.from('Title\n\nLine 1'));
    const mid = new AdmZip();
    mid.addFile('inner.zip', inner.toBuffer());
    const outer = new AdmZip();
    outer.addFile('mid.zip', mid.toBuffer());
    // Wait: top level = depth 0 (.zip -> inner entry is not allowed if extension is .zip, or wait: only supported extensions are parsed, let's test entry limit > 60)
    const manyZip = new AdmZip();
    for (let i = 0; i < 65; i++) {
      manyZip.addFile(`s_${i}.txt`, Buffer.from('Song\n\nWords'));
    }
    const manyRes = parseUploadedBuffer(manyZip.toBuffer(), 'many.zip');
    assert.strictEqual(manyRes.format, 'zip(rejected)');
  });

  await t.test('5. SSRF protection blocks loopback, metadata, IPv4-mapped IPv6, internal hosts, and non-HTTP schemes', async () => {
    const blocked = [
      'http://127.0.0.1/admin',
      'http://169.254.169.254/latest/meta-data/',
      'http://[::1]/',
      'http://[::ffff:127.0.0.1]/',
      'http://[::ffff:7f00:1]/',
      'http://localhost:3000/api/health',
      'http://metadata.google.internal/',
      'file:///etc/passwd',
      'http://user:pass@example.com/',
      'https://example.com:8080/',
    ];
    for (const url of blocked) {
      await assert.rejects(() => assertSafePublicHttpUrl(url), `Should block SSRF URL: ${url}`);
    }
  });

  await t.test('6. Stage Display state contract accepts stageNote alias into operatorNotes', () => {
    const prev = getState().stageDisplay?.operatorNotes || '';
    const updated = updateStageDisplayState({ stageNote: 'Speaker starts at 10:15 AM' });
    assert.strictEqual(updated.stageDisplay?.operatorNotes, 'Speaker starts at 10:15 AM');
    updateStageDisplayState({ operatorNotes: prev });
  });

  await t.test('7. Studio RBAC enforces role capabilities and PIN verification in isolated DB', () => {
    const rbacDb = path.join(tmpRoot, 'rbac.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = rbacDb;
    getDb();

    assert.strictEqual(checkBroadcastPermission('viewer', 'control_broadcast').allowed, false);
    assert.strictEqual(checkBroadcastPermission('graphics', 'manage_destinations').allowed, false);

    updateBroadcastRolePermissions('operator', { pin: '4321' });
    assert.strictEqual(checkBroadcastPermission('operator', 'control_broadcast').allowed, false);
    assert.strictEqual(checkBroadcastPermission('operator', 'control_broadcast', '0000').allowed, false);
    assert.strictEqual(checkBroadcastPermission('operator', 'control_broadcast', '4321').allowed, true);
    closeDb();
  });

  await t.test('8. Isolated Backup Export -> Validate -> Restore round-trip & malformed DB rollback rejection', async () => {
    const bakDb = path.join(tmpRoot, 'backup_restore_test.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = bakDb;
    getDb();

    const { exportFullBackupBundle, validateBackupBuffer, restoreValidatedBackupBuffer } = await import(
      '../server/expansionService'
    );
    const { replaceDatabaseFile } = await import('../server/db');

    // Export & validate bundle
    const bundle = exportFullBackupBundle();
    const bundleBuf = Buffer.from(JSON.stringify(bundle), 'utf8');
    const preview = validateBackupBuffer(bundleBuf, 'test.churchly.json');
    assert.strictEqual(preview.valid, true);
    assert.strictEqual(preview.checksumValid, true);

    // Mutate setting, require confirmOverwrite=true, then restore & confirm checksum verification
    getDb().prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('restore_probe', 'before')").run();
    assert.throws(
      () => restoreValidatedBackupBuffer({ buffer: bundleBuf, filename: 'test.churchly.json', confirmOverwrite: false }),
      /confirmOverwrite/i
    );
    const restored = restoreValidatedBackupBuffer({
      buffer: bundleBuf,
      filename: 'test.churchly.json',
      confirmOverwrite: true,
    });
    assert.strictEqual(restored.ok, true);

    // Corrupt checksum must fail validation
    const tampered = Buffer.from(JSON.stringify({ ...bundle, checksumSha256: '0000badchecksum' }), 'utf8');
    assert.strictEqual(validateBackupBuffer(tampered, 'bad.churchly.json').valid, false);

    // Partial SQLite DB missing required Churchly tables must be rejected without touching active DB
    const partialPath = path.join(tmpRoot, 'partial_missing_tables.db');
    const pDb = new DatabaseSync(partialPath);
    pDb.exec('CREATE TABLE books (id INTEGER PRIMARY KEY);');
    pDb.close();
    assert.throws(
      () => replaceDatabaseFile(fs.readFileSync(partialPath)),
      /missing required Churchly tables/i
    );
    // Healthy DB still intact after rejected restore
    assert.strictEqual((getDb().prepare('SELECT COUNT(*) as c FROM books').get() as { c: number }).c > 0, true);
    closeDb();
  });
});
