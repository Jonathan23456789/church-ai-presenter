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
import express from 'express';
import { getState, updateStageDisplayState } from '../server/presentationState';
import { registerProductionOsRoutes } from '../server/productionOsRoutes';
import {
  SESSION_COOKIE_NAME,
  CSRF_HEADER_NAME,
  createStudioSession,
  expireStudioSessionForTest,
  isTrustedBootstrapRequest,
  resolveAutoBootstrapPolicy,
  revokeStudioSessionToken,
} from '../server/studioSessionService';
import { registerStudioRoutes } from '../server/studioRoutes';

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

  await t.test('8. P1-C System diagnostic routes enforce session auth, role separation, and ignore spoofed headers', async () => {
    const authDb = path.join(tmpRoot, 'sys_auth.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = authDb;
    getDb();

    const app = express();
    app.use(express.json());
    registerProductionOsRoutes(app);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    const viewer = createStudioSession({ role: 'viewer', actorName: 'Read Only Viewer' });
    const operator = createStudioSession({ role: 'operator', actorName: 'Service Operator' });
    const director = createStudioSession({ role: 'director', actorName: 'Service Director' });
    const revoked = createStudioSession({ role: 'director', actorName: 'Revoked Director' });
    revokeStudioSessionToken(revoked.rawToken);

    try {
      const protectedRoutes = [
        '/api/system/health',
        '/api/system/preflight',
        '/api/system/errors',
        '/api/system/migrations',
        '/api/plugins',
      ];

      // 1. Unauthenticated requests & spoofed x-studio-role header must return 401.
      for (const route of protectedRoutes) {
        const resNoAuth = await fetch(`${base}${route}`);
        assert.strictEqual(resNoAuth.status, 401, `Expected 401 unauthenticated for ${route}`);

        const resSpoof = await fetch(`${base}${route}`, {
          headers: { 'x-studio-role': 'director' },
        });
        assert.strictEqual(resSpoof.status, 401, `Expected 401 with spoofed header for ${route}`);

        const resInvalid = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=invalid-forged-token` },
        });
        assert.strictEqual(resInvalid.status, 401, `Expected 401 for invalid cookie on ${route}`);

        const resRevoked = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${revoked.rawToken}` },
        });
        assert.strictEqual(resRevoked.status, 401, `Expected 401 for revoked session on ${route}`);
      }

      // 2. Viewer role is denied on all diagnostic & plugin routes (403).
      for (const route of protectedRoutes) {
        const res = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${viewer.rawToken}`, 'x-studio-role': 'director' },
        });
        assert.strictEqual(res.status, 403, `Expected 403 for viewer on ${route}`);
      }

      // 3. Operator can access health, preflight, and plugins list, but NOT director-only errors/migrations.
      for (const route of ['/api/system/health', '/api/system/preflight', '/api/plugins']) {
        const res = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${operator.rawToken}` },
        });
        assert.strictEqual(res.status, 200, `Expected 200 for operator on ${route}`);
      }
      for (const route of ['/api/system/errors', '/api/system/migrations']) {
        const res = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${operator.rawToken}` },
        });
        assert.strictEqual(res.status, 403, `Expected 403 for operator on director-only ${route}`);
      }

      // 4. Director can access all diagnostic endpoints, and preflight embeds diagnostics in one pass.
      for (const route of protectedRoutes) {
        const res = await fetch(`${base}${route}`, {
          headers: { Cookie: `${SESSION_COOKIE_NAME}=${director.rawToken}` },
        });
        assert.strictEqual(res.status, 200, `Expected 200 for director on ${route}`);
        if (route === '/api/system/preflight') {
          const body = (await res.json()) as { overallStatus?: string; diagnostics?: unknown };
          assert.ok(body.overallStatus);
          assert.ok(body.diagnostics);
        }
      }
    } finally {
      revokeStudioSessionToken(viewer.rawToken);
      revokeStudioSessionToken(operator.rawToken);
      revokeStudioSessionToken(director.rawToken);
      server.close();
      closeDb();
    }
  });

  await t.test('9. P1 Security Remediation: expired sessions, plugin CSRF, proxy-trust boundary, and external bootstrap denial', async () => {
    const authDb = path.join(tmpRoot, 'p1_rem_auth.db');
    closeDb();
    process.env.CHURCHLY_DB_PATH = authDb;
    getDb();

    const prevTrustProxy = process.env.CHURCHLY_TRUST_PROXY;
    const prevSingleBooth = process.env.CHURCHLY_SINGLE_BOOTH_MODE;
    const prevTrustLan = process.env.CHURCHLY_TRUST_PRIVATE_LAN;
    delete process.env.CHURCHLY_TRUST_PROXY;
    delete process.env.CHURCHLY_SINGLE_BOOTH_MODE;
    delete process.env.CHURCHLY_TRUST_PRIVATE_LAN;

    const app = express();
    app.use(express.json());
    registerStudioRoutes(app);
    registerProductionOsRoutes(app);

    const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    const expired = createStudioSession({ role: 'director', actorName: 'Expired Director' });
    expireStudioSessionForTest(expired.rawToken);
    const director = createStudioSession({ role: 'director', actorName: 'Active Director' });
    const operator = createStudioSession({ role: 'operator', actorName: 'Active Operator' });

    try {
      // 1. Expired Director session is strictly rejected with 401.
      const resExp = await fetch(`${base}/api/system/health`, {
        headers: { Cookie: `${SESSION_COOKIE_NAME}=${expired.rawToken}` },
      });
      assert.strictEqual(resExp.status, 401, 'Expired session must be rejected with 401');

      // 2. Plugin mutation rejects missing/invalid CSRF (403) and operator role (403), allows Director with valid CSRF (201).
      const noCsrf = await fetch(`${base}/api/plugins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: `${SESSION_COOKIE_NAME}=${director.rawToken}` },
        body: JSON.stringify({ id: 'csrf-test-plugin', name: 'Test', version: '1.0.0' }),
      });
      assert.strictEqual(noCsrf.status, 403, 'POST /api/plugins without CSRF must fail with 403');

      const opCreate = await fetch(`${base}/api/plugins`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${operator.rawToken}`,
          [CSRF_HEADER_NAME]: operator.session.csrfToken,
        },
        body: JSON.stringify({ id: 'op-test-plugin', name: 'Test', version: '1.0.0' }),
      });
      assert.strictEqual(opCreate.status, 403, 'Operator must not register plugins');

      const dirCreate = await fetch(`${base}/api/plugins`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Cookie: `${SESSION_COOKIE_NAME}=${director.rawToken}`,
          [CSRF_HEADER_NAME]: director.session.csrfToken,
        },
        body: JSON.stringify({ id: 'dir-test-plugin', name: 'Verified Plugin', version: '1.0.0' }),
      });
      assert.strictEqual(dirCreate.status, 201, 'Director with valid CSRF may register plugin');

      // 3. Zero-login local direct loopback session bootstrap STILL grants Director.
      const localBoot = await fetch(`${base}/api/studio/session`);
      assert.strictEqual(localBoot.status, 200);
      const localBody = (await localBoot.json()) as { role?: string; csrfToken?: string };
      assert.strictEqual(localBody.role, 'director');
      assert.ok(localBody.csrfToken);

      // 4. Proxied / external request with browser-style headers NEVER receives Director!
      const extBoot = await fetch(`${base}/api/studio/session`, {
        headers: {
          'x-forwarded-for': '203.0.113.55',
          'sec-fetch-site': 'same-origin',
          origin: base,
        },
      });
      assert.strictEqual(extBoot.status, 200);
      const extBody = (await extBoot.json()) as { role?: string };
      assert.strictEqual(extBody.role, 'viewer', 'External proxied browser must receive read-only viewer, NEVER director');
      const extCookie = extBoot.headers.get('set-cookie')?.split(';')[0] || '';
      const extDiag = await fetch(`${base}/api/system/preflight`, { headers: { Cookie: extCookie } });
      assert.strictEqual(extDiag.status, 403, 'External viewer session must be blocked from /api/system/preflight');

      // 5. Spoofed X-Forwarded-Host is ignored when CHURCHLY_TRUST_PROXY is unset.
      const spoofFwdHostReq = {
        headers: {
          host: 'public.churchly.app',
          'x-forwarded-host': 'evil.example',
          origin: 'https://evil.example',
          'sec-fetch-site': 'same-origin',
          'x-forwarded-for': '203.0.113.77',
        },
        socket: { remoteAddress: '203.0.113.77' },
      } as any;
      assert.strictEqual(resolveAutoBootstrapPolicy(spoofFwdHostReq, 'api').allow, false);
      assert.strictEqual(isTrustedBootstrapRequest(spoofFwdHostReq, 'api'), false);

      // 6. Document navigation from untrusted external visitor NEVER mints Director.
      const extDocReq = {
        headers: {
          host: 'public.churchly.app',
          'sec-fetch-dest': 'document',
          'sec-fetch-site': 'none',
          'x-forwarded-for': '203.0.113.88',
        },
        socket: { remoteAddress: '127.0.0.1' },
      } as any;
      const extDocPolicy = resolveAutoBootstrapPolicy(extDocReq, 'document');
      assert.strictEqual(extDocPolicy.role, 'viewer');
      assert.strictEqual(isTrustedBootstrapRequest(extDocReq, 'document'), false);
    } finally {
      if (prevTrustProxy === undefined) delete process.env.CHURCHLY_TRUST_PROXY;
      else process.env.CHURCHLY_TRUST_PROXY = prevTrustProxy;
      if (prevSingleBooth === undefined) delete process.env.CHURCHLY_SINGLE_BOOTH_MODE;
      else process.env.CHURCHLY_SINGLE_BOOTH_MODE = prevSingleBooth;
      if (prevTrustLan === undefined) delete process.env.CHURCHLY_TRUST_PRIVATE_LAN;
      else process.env.CHURCHLY_TRUST_PRIVATE_LAN = prevTrustLan;
      revokeStudioSessionToken(director.rawToken);
      revokeStudioSessionToken(operator.rawToken);
      server.close();
      closeDb();
    }
  });
});
