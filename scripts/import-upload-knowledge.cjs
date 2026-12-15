#!/usr/bin/env node
/* Private local migration only. Never put an attachment bundle in public/GitHub. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_FILE = 32 * 1024 * 1024;
const MAX_TOTAL = 300 * 1024 * 1024;
const SHA = /^[a-f0-9]{64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const KINDS = new Set(['design', 'guide', 'audit', 'image', 'sensitive']);
const digest = bytes => crypto.createHash('sha256').update(bytes).digest('hex');
const fail = code => { throw new Error(code); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const inside = (parent, child) => { const relative = path.relative(parent, child); return relative === '' || (!relative.startsWith('..' + path.sep) && relative !== '..' && !path.isAbsolute(relative)); };

function plainPath(target) {
  let current = path.resolve(target);
  for (;;) {
    if (fs.existsSync(current) && fs.lstatSync(current).isSymbolicLink()) fail('LINK_OR_JUNCTION_REFUSED');
    const parent = path.dirname(current);
    if (parent === current) return;
    current = parent;
  }
}
function relativeFile(root, relative, expectedPrefix) {
  if (typeof relative !== 'string' || !relative.startsWith(expectedPrefix) || relative.includes('\\') || relative.includes(':') || /[\x00-\x1f]/.test(relative) || relative.split('/').some(part => !part || part === '.' || part === '..')) fail('INVALID_RELATIVE_PATH');
  const target = path.resolve(root, relative);
  if (!inside(root, target)) fail('PATH_OUTSIDE_BUNDLE');
  plainPath(target);
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) fail('BUNDLE_FILE_MISSING');
  return target;
}
function hashFile(file) {
  plainPath(file);
  const fd = fs.openSync(file, 'r');
  try {
    const before = fs.fstatSync(fd);
    if (!before.isFile()) fail('EXPECTED_REGULAR_FILE');
    const hash = crypto.createHash('sha256');
    const buffer = Buffer.allocUnsafe(1024 * 1024);
    let size = 0;
    for (;;) { const read = fs.readSync(fd, buffer, 0, buffer.length, null); if (!read) break; hash.update(buffer.subarray(0, read)); size += read; }
    const after = fs.fstatSync(fd);
    if (size !== before.size || before.size !== after.size || before.mtimeMs !== after.mtimeMs) fail('SOURCE_CHANGED_DURING_READ');
    return { sha256: hash.digest('hex'), bytes: size };
  } finally { fs.closeSync(fd); }
}
function checkedFile(file, sha256, bytes) {
  const stat = fs.statSync(file);
  if (stat.size !== bytes) fail('BYTE_COUNT_MISMATCH');
  const actual = hashFile(file);
  if (actual.sha256 !== sha256 || actual.bytes !== bytes) fail('SHA256_MISMATCH');
  return actual;
}
function jsonBytes(value) { return Buffer.from(JSON.stringify(value, null, 2) + '\n', 'utf8'); }
function readJson(file, fallback) {
  plainPath(file);
  if (!fs.existsSync(file)) return fallback;
  if (fs.statSync(file).size > MAX_FILE) fail('METADATA_TOO_LARGE');
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
  catch { fail('INVALID_JSON'); }
}
function fingerprint(file) { return fs.existsSync(file) ? hashFile(file).sha256 : null; }
function writeAtomic(file, bytes) {
  plainPath(file);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temporary = path.join(path.dirname(file), '.' + crypto.randomUUID() + '.tmp');
  try {
    fs.writeFileSync(temporary, bytes, { flag: 'wx', mode: 0o600 });
    const fd = fs.openSync(temporary, 'r+');
    try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    fs.renameSync(temporary, file);
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function validateRecord(record, item) {
  if (!object(record) || !object(record.document) || record.document.id !== item.sha256 || record.document.sha256 !== item.sha256 || !Array.isArray(record.blocks) || record.blocks.length > 100000) fail('RECORD_IDENTITY_MISMATCH');
  if (record.document.bytes !== undefined && record.document.bytes !== item.bytes) fail('RECORD_SIZE_MISMATCH');
  if (record.document.blocks !== undefined && record.document.blocks !== record.blocks.length) fail('RECORD_BLOCK_COUNT_MISMATCH');
  for (const block of record.blocks) {
    if (!object(block) || typeof block.text !== 'string' || block.text.length > 1000000 || typeof block.location !== 'string' || block.location.length > 500 || typeof block.method !== 'string' || block.method.length > 100) fail('INVALID_RECORD_BLOCK');
  }
}
function policyFor(item) {
  const knowledge = item.knowledge;
  const image = /\.(png|jpe?g|webp|gif|bmp|tiff?|svg)$/i.test(item.name) || /\.(png|jpe?g|webp|gif|bmp|tiff?|svg)$/i.test(item.path);
  const kind = knowledge.kind === 'sensitive' ? 'sensitive' : image ? 'image' : knowledge.kind;
  return { id: item.sha256, enabled: knowledge.enabled && kind !== 'image' && kind !== 'sensitive', kind, priority: knowledge.priority, ...(knowledge.supersededBy ? { supersededBy: knowledge.supersededBy } : {}) };
}
function checkBundle(bundleRoot, expected) {
  const manifestFile = path.join(bundleRoot, 'bundle.json');
  plainPath(manifestFile);
  if (!fs.existsSync(manifestFile)) fail('BUNDLE_MANIFEST_MISSING');
  if (fs.statSync(manifestFile).size > MAX_FILE) fail('METADATA_TOO_LARGE');
  const manifestBytes = fs.readFileSync(manifestFile);
  const manifestHash = digest(manifestBytes);
  if (expected !== undefined && (!SHA.test(expected) || expected !== manifestHash)) fail('MANIFEST_SHA256_MISMATCH');
  let bundle;
  try { bundle = JSON.parse(manifestBytes.toString('utf8').replace(/^\uFEFF/, '')); }
  catch { fail('INVALID_JSON'); }
  if (!object(bundle) || bundle.version !== 1 || !Array.isArray(bundle.documents) || bundle.documents.length < 1 || bundle.documents.length > 100) fail('INVALID_BUNDLE_MANIFEST');
  const seen = new Set();
  let totalBytes = 0;
  const documents = bundle.documents.map(item => {
    if (!object(item) || !SHA.test(item.sha256) || seen.has(item.sha256)) fail('INVALID_OR_DUPLICATE_SOURCE_HASH');
    seen.add(item.sha256);
    if (typeof item.name !== 'string' || !item.name.trim() || item.name.length > 200 || /[\x00-\x1f\\/]/.test(item.name)) fail('INVALID_DOCUMENT_NAME');
    if (typeof item.category !== 'string' || item.category.length > 100 || typeof item.note !== 'string' || item.note.length > 4000) fail('INVALID_DOCUMENT_METADATA');
    if (!Number.isSafeInteger(item.bytes) || item.bytes < 1 || item.bytes > MAX_FILE) fail('ORIGINAL_SIZE_LIMIT');
    if (!object(item.knowledge) || typeof item.knowledge.enabled !== 'boolean' || !KINDS.has(item.knowledge.kind) || !Number.isSafeInteger(item.knowledge.priority) || item.knowledge.priority < 0 || item.knowledge.priority > 1000 || (item.knowledge.supersededBy !== undefined && !SHA.test(item.knowledge.supersededBy))) fail('INVALID_KNOWLEDGE_POLICY');
    if (typeof item.path !== 'string' || !new RegExp('^originals/' + item.sha256 + '\\.[a-z0-9]{1,10}$').test(item.path)) fail('INVALID_ORIGINAL_PATH');
    const originalFile = relativeFile(bundleRoot, item.path, 'originals/');
    checkedFile(originalFile, item.sha256, item.bytes);
    totalBytes += item.bytes;
    let record;
    let recordFile;
    if (item.recordPath !== undefined) {
      if (item.recordPath !== `records/${item.sha256}.json` || !SHA.test(item.recordSha256) || !Number.isSafeInteger(item.recordBytes) || item.recordBytes < 1 || item.recordBytes > MAX_FILE) fail('INVALID_RECORD_MANIFEST');
      recordFile = relativeFile(bundleRoot, item.recordPath, 'records/');
      checkedFile(recordFile, item.recordSha256, item.recordBytes);
      const recordBytes = fs.readFileSync(recordFile);
      if (recordBytes.length !== item.recordBytes || digest(recordBytes) !== item.recordSha256) fail('RECORD_CHANGED_DURING_READ');
      try { record = JSON.parse(recordBytes.toString('utf8').replace(/^\uFEFF/, '')); }
      catch { fail('INVALID_JSON'); }
      validateRecord(record, item);
      totalBytes += item.recordBytes;
    } else if (item.recordSha256 !== undefined || item.recordBytes !== undefined) fail('RECORD_PATH_REQUIRED');
    if (totalBytes > MAX_TOTAL) fail('BUNDLE_TOTAL_SIZE_LIMIT');
    return { ...item, originalFile, recordFile, record, policy: policyFor(item) };
  });
  return { documents, totalBytes, manifestHash };
}

function readStore(dataDir) {
  const indexFile = path.join(dataDir, 'documents/index.json');
  const manifestFile = path.join(dataDir, 'reference-corpus/manifest.json');
  const policyFile = path.join(dataDir, 'reference-corpus/knowledge-policy.json');
  const before = { [indexFile]: fingerprint(indexFile), [manifestFile]: fingerprint(manifestFile), [policyFile]: fingerprint(policyFile) };
  const index = readJson(indexFile, []);
  const manifest = readJson(manifestFile, { version: 1, documents: [], missing: [] });
  const policy = readJson(policyFile, { version: 1, entries: [] });
  if (!Array.isArray(index) || !object(manifest) || !Array.isArray(manifest.documents) || !object(policy) || policy.version !== 1 || !Array.isArray(policy.entries)) fail('INVALID_EXISTING_STORE');
  const byHash = new Map();
  const ids = new Set();
  for (const item of index) {
    if (!object(item) || !UUID.test(item.id) || ids.has(item.id) || !Number.isSafeInteger(item.size) || item.size < 1) fail('INVALID_EXISTING_DOCUMENT_INDEX');
    ids.add(item.id);
    const file = path.join(dataDir, 'documents', item.id + '.bin');
    if (!fs.existsSync(file) || fs.statSync(file).size !== item.size) fail('EXISTING_DOCUMENT_SIZE_MISMATCH');
    const actual = hashFile(file);
    if (item.sha256 && item.sha256 !== actual.sha256) fail('EXISTING_DOCUMENT_SHA256_MISMATCH');
    const prior = byHash.get(actual.sha256);
    if (!prior || (prior.deletedAt && !item.deletedAt)) byHash.set(actual.sha256, item);
  }
  for (const entries of [manifest.documents, policy.entries]) {
    const uniqueIds = new Set();
    for (const item of entries) {
      if (!object(item) || !SHA.test(item.id) || uniqueIds.has(item.id)) fail('INVALID_EXISTING_CORPUS_ID');
      uniqueIds.add(item.id);
    }
  }
  return { indexFile, manifestFile, policyFile, before, index, manifest, policy, byHash };
}

function importBundle(options) {
  const bundleRoot = path.resolve(options.bundle || '');
  const dataDir = path.resolve(options.dataDir || '');
  if (!options.bundle || !options.dataDir) fail('BUNDLE_AND_DATA_DIR_REQUIRED');
  plainPath(bundleRoot);
  plainPath(dataDir);
  const testing = options.testMode === true && process.env.VITEST === 'true';
  if (!testing) {
    if (process.platform !== 'win32' || !inside('D:\\bareunfund\\temp', bundleRoot) || path.relative('D:\\bareunfund\\site\\.data', dataDir) !== '') fail('PRIVATE_WINDOWS_INSTALLATION_REQUIRED');
  }
  if (inside(bundleRoot, dataDir) || inside(dataDir, bundleRoot)) fail('BUNDLE_AND_STORE_MUST_BE_SEPARATE');
  if (options.apply && !options.expectedManifestSha256) fail('EXPECTED_MANIFEST_SHA256_REQUIRED');
  const bundle = checkBundle(bundleRoot, options.expectedManifestSha256);
  const store = readStore(dataDir);
  const counts = { documentsInBundle: bundle.documents.length, bytesVerified: bundle.totalBytes, addedDocuments: 0, existingActive: 0, skippedTrash: 0, addedReferences: 0, preservedRecords: 0, disabledPolicies: 0 };
  const eligible = [];
  for (const item of bundle.documents) {
    const existing = store.byHash.get(item.sha256);
    if (existing?.deletedAt) { counts.skippedTrash++; continue; }
    if (existing) counts.existingActive++; else counts.addedDocuments++;
    if (!item.policy.enabled) counts.disabledPolicies++;
    if (!store.manifest.documents.some(source => source.id === item.sha256)) counts.addedReferences++;
    const existingRecord = readJson(path.join(dataDir, 'reference-corpus/records', item.sha256 + '.json'), null);
    if (existingRecord) { validateRecord(existingRecord, item); counts.preservedRecords++; }
    eligible.push({ ...item, existing });
  }
  const summary = { mode: options.apply ? 'applied' : 'dry-run', manifestSha256: bundle.manifestHash, ...counts, backup: null };
  if (!options.apply) return summary;

  // Stage under the existing private data ACL, never in a web-served directory.
  fs.mkdirSync(dataDir, { recursive: true });
  const space = fs.statfsSync(dataDir);
  // Originals are kept in both the administrator archive and the source corpus;
  // leave room for staging plus the final copies and rollback metadata.
  if (Number(space.bavail) * Number(space.bsize) < bundle.totalBytes * 4 + 64 * 1024 * 1024) fail('INSUFFICIENT_PRIVATE_DISK_SPACE');
  const runId = crypto.randomUUID();
  const runDir = path.join(dataDir, 'imports', runId);
  const staging = path.join(runDir, 'staging');
  const backup = path.join(runDir, 'backup');
  fs.mkdirSync(staging, { recursive: true });
  fs.mkdirSync(backup, { recursive: true });
  const writes = [];
  const now = new Date().toISOString();
  const nextIndex = [...store.index];
  const nextManifest = { ...store.manifest, importedAt: now, documents: [...store.manifest.documents] };
  const nextPolicy = { ...store.policy, version: 1, updatedAt: now, entries: [...store.policy.entries] };
  const stageBytes = (target, bytes) => {
    plainPath(target);
    const file = path.join(staging, String(writes.length) + '.bin');
    fs.writeFileSync(file, bytes, { flag: 'wx', mode: 0o600 });
    writes.push({ target, staged: file, sha256: digest(bytes), previous: fingerprint(target) });
  };
  const stageOriginal = (target, item) => {
    plainPath(target);
    if (fs.existsSync(target)) { checkedFile(target, item.sha256, item.bytes); return; }
    const file = path.join(staging, String(writes.length) + '.bin');
    fs.copyFileSync(item.originalFile, file, fs.constants.COPYFILE_EXCL);
    checkedFile(file, item.sha256, item.bytes);
    writes.push({ target, staged: file, sha256: item.sha256, previous: null });
  };
  let lockFd;
  let keepLockForRecovery = false;
  const lock = path.join(dataDir, 'documents/index.lock');
  const journalFile = path.join(runDir, 'journal.json');
  let journal = { version: 1, state: 'staging', manifestSha256: bundle.manifestHash, changes: [] };
  const committed = [];
  try {
    for (const item of eligible) {
      if (!item.existing) {
        const id = crypto.randomUUID();
        stageOriginal(path.join(dataDir, 'documents', id + '.bin'), item);
        nextIndex.unshift({ id, name: item.name, category: item.category.trim() || '원본 자료', note: item.note.trim(), size: item.bytes, createdAt: now, sha256: item.sha256, sourceBundleSha256: bundle.manifestHash });
      }
      const extension = path.extname(item.path);
      stageOriginal(path.join(dataDir, 'reference-corpus/originals', item.sha256 + extension), item);
      const recordTarget = path.join(dataDir, 'reference-corpus/records', item.sha256 + '.json');
      const existingRecord = readJson(recordTarget, null);
      let record = existingRecord || item.record;
      if (existingRecord) validateRecord(existingRecord, item);
      const sensitive = item.policy.kind === 'sensitive';
      if (!record || sensitive) {
        record = { document: { id: item.sha256, name: item.name, sha256: item.sha256, bytes: item.bytes, kind: item.policy.kind, status: sensitive ? 'archived-sensitive' : 'archived-review-needed', blocks: 0, pageCount: null, ocrPending: [], verification: sensitive ? '관리자 전용 원본 보관 · 상담 검색 제외' : '원본 보관 · 추출 및 검토 필요' }, blocks: [] };
      }
      validateRecord(record, item);
      if (!existingRecord || (sensitive && existingRecord.blocks.length > 0)) stageBytes(recordTarget, jsonBytes(record));
      const source = { ...record.document, id: item.sha256, sha256: item.sha256, name: item.name, bytes: item.bytes, blocks: record.blocks.length };
      const existingSource = nextManifest.documents.findIndex(entry => entry.id === item.sha256);
      if (existingSource < 0) nextManifest.documents.push(source);
      else if (sensitive) nextManifest.documents[existingSource] = { ...nextManifest.documents[existingSource], ...source };
      const policyIndex = nextPolicy.entries.findIndex(entry => entry.id === item.sha256);
      if (policyIndex < 0) nextPolicy.entries.push(item.policy);
      else nextPolicy.entries[policyIndex] = { ...nextPolicy.entries[policyIndex], ...item.policy };
    }
    if (Array.isArray(nextManifest.missing)) nextManifest.missing = nextManifest.missing.filter(name => !nextManifest.documents.some(doc => doc.name === name));
    // References are ready before discovery/policy/index metadata becomes visible.
    stageBytes(store.manifestFile, jsonBytes(nextManifest));
    stageBytes(store.policyFile, jsonBytes(nextPolicy));
    stageBytes(store.indexFile, jsonBytes(nextIndex));
    if (fingerprint(path.join(bundleRoot, 'bundle.json')) !== bundle.manifestHash) fail('BUNDLE_CHANGED_AFTER_VALIDATION');
    if (testing && typeof options.beforeLock === 'function') options.beforeLock();
    fs.mkdirSync(path.dirname(lock), { recursive: true });
    try { lockFd = fs.openSync(lock, 'wx', 0o600); }
    catch (error) { if (error.code === 'EEXIST') fail('DOCUMENT_STORE_BUSY_RETRY'); throw error; }
    for (const [file, before] of Object.entries(store.before)) if (fingerprint(file) !== before) fail('STORE_CHANGED_RETRY');
    // The complete write set is checked before any target is changed.
    for (const change of writes) {
      if (fingerprint(change.target) !== change.previous) fail('TARGET_CHANGED_RETRY');
      if (fingerprint(change.staged) !== change.sha256) fail('STAGED_FILE_CHANGED');
      if (change.previous !== null) {
        change.backup = path.join(backup, String(journal.changes.length) + '.bin');
        fs.copyFileSync(change.target, change.backup, fs.constants.COPYFILE_EXCL);
        if (fingerprint(change.backup) !== change.previous) fail('BACKUP_VERIFICATION_FAILED');
      }
      journal.changes.push({ target: path.relative(dataDir, change.target).replaceAll('\\', '/'), previous: change.previous, sha256: change.sha256, backup: change.backup ? path.relative(runDir, change.backup).replaceAll('\\', '/') : null });
    }
    journal.state = 'prepared';
    writeAtomic(journalFile, jsonBytes(journal));
    for (const change of writes) {
      if (fingerprint(change.target) !== change.previous) fail('TARGET_CHANGED_DURING_COMMIT');
      writeAtomic(change.target, fs.readFileSync(change.staged));
      committed.push(change);
      if (fingerprint(change.target) !== change.sha256) fail('COMMIT_VERIFICATION_FAILED');
      if (testing && options.failAfterWrites === committed.length) fail('TEST_INJECTED_COMMIT_FAILURE');
    }
    journal.state = 'committed';
    writeAtomic(journalFile, jsonBytes(journal));
    // Remove only this validated run's staging files. Keep the verified rollback copy.
    for (const change of writes) if (fs.existsSync(change.staged)) fs.unlinkSync(change.staged);
    fs.rmdirSync(staging);
    return { ...summary, ...counts, backup: runDir };
  } catch (error) {
    let rollbackFailed = false;
    for (const change of [...committed].reverse()) {
      try {
        if (fingerprint(change.target) !== change.sha256) fail('ROLLBACK_TARGET_CHANGED');
        if (change.previous === null) fs.unlinkSync(change.target);
        else { if (fingerprint(change.backup) !== change.previous) fail('ROLLBACK_BACKUP_CHANGED'); writeAtomic(change.target, fs.readFileSync(change.backup)); }
      } catch { rollbackFailed = true; }
    }
    journal.state = rollbackFailed ? 'recovery-required' : 'rolled-back';
    try { writeAtomic(journalFile, jsonBytes(journal)); } catch { rollbackFailed = true; }
    if (rollbackFailed) { keepLockForRecovery = true; fail('ROLLBACK_REQUIRES_OPERATOR_REVIEW'); }
    throw error;
  } finally {
    if (lockFd !== undefined) { fs.closeSync(lockFd); if (!keepLockForRecovery) fs.unlinkSync(lock); }
  }
}

function main(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i];
    if (key === '--apply') options.apply = true;
    else if (['--bundle', '--data-dir', '--expected-manifest-sha256'].includes(key) && argv[i + 1]) {
      options[{ '--bundle': 'bundle', '--data-dir': 'dataDir', '--expected-manifest-sha256': 'expectedManifestSha256' }[key]] = argv[++i];
    } else fail('INVALID_ARGUMENT');
  }
  return importBundle(options);
}
module.exports = { importBundle, main };
if (require.main === module) {
  try { console.log(JSON.stringify(main(process.argv.slice(2)))); }
  catch (error) {
    // File names, file contents, environment variables and credentials are never logged.
    console.error(JSON.stringify({ error: /^[A-Z0-9_]+$/.test(error.message) ? error.message : 'IMPORT_FAILED_CHECK_PRIVATE_JOURNAL' }));
    process.exitCode = 1;
  }
}
