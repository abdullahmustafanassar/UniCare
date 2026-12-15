import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {request} from 'node:https';

const target = new URL(process.env.SCANNER_TEST_URL);
assert.equal(target.protocol, 'https:');
assert.equal(target.pathname, '/scan');
assert.equal(target.username + target.password + target.search + target.hash, '');
const ca = readFileSync(process.env.SCANNER_TEST_CA_FILE);
const token = readFileSync(process.env.SCANNER_TEST_TOKEN_FILE, 'utf8').trim();
assert.match(token, /^[A-Za-z0-9_-]{32,96}$/);
const mode = process.argv[2] ?? 'ready';
assert.ok(['ready', 'daemon-down'].includes(mode), 'Expected ready or daemon-down');

// Generated fixture only. Never accept a document path or upload customer data.
let pdf = '%PDF-1.4\n';
const objects = [
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] >>',
];
const offsets = [];
for (const [i, value] of objects.entries()) {
  offsets.push(pdf.length);
  pdf += (i + 1) + ' 0 obj\n' + value + '\nendobj\n';
}
const xref = pdf.length;
pdf += 'xref\n0 4\n0000000000 65535 f \n';
for (const offset of offsets) pdf += String(offset).padStart(10, '0') + ' 00000 n \n';
pdf += 'trailer\n<< /Size 4 /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
const bytes = Buffer.from(pdf, 'ascii');
const hash = createHash('sha256').update(bytes).digest('hex');

async function expect(status, authorization = token, digest = hash) {
  const result = await new Promise((resolve, reject) => {
    const req = request(target, {
      method: 'POST', ca, rejectUnauthorized: true, agent: false,
      signal: AbortSignal.timeout(20_000),
      headers: {
        'content-type': 'application/octet-stream', 'content-length': bytes.length,
        authorization: 'Bearer ' + authorization, 'x-content-sha256': digest,
      },
    }, res => {
      res.on('error', reject);
      res.on('end', () => resolve({status: res.statusCode, headers: res.headers}));
      res.resume();
    });
    req.on('error', reject);
    req.end(bytes);
  });
  assert.equal(result.status, status);
  assert.equal(result.headers['cache-control'], 'no-store');
  assert.equal(result.headers['x-scan-verdict'], status === 204 ? 'clean' : undefined);
  assert.equal(result.headers['x-content-sha256'], status === 204 ? hash : undefined);
}

await expect(401, 'synthetic-invalid-token');
await expect(400, token, '0'.repeat(64));
await expect(mode === 'ready' ? 204 : 503);
console.log('Scanner HTTPS smoke passed: ' + mode);
