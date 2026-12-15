import fs from "node:fs";
import path from "node:path";
import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SESSION_MS = 2 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const HASH_OPTIONS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const root = () => path.resolve(process.env.BAREUN_DATA_DIR || path.join(process.cwd(), ".data"), "admin");
const file = () => path.join(root(), "auth.json");
type Account = { username: string; salt: string; passwordHash: string; updatedAt: string };
type Session = { hash: string; expiresAt: number };
type Attempt = { key: string; count: number; startedAt: number };
type AuthStore = { version: 1; account: Account | null; sessions: Session[]; attempts: Attempt[] };
export type AdminIdentity = { username: string; role: "master"; expiresAt: string };
export type AdminSession = AdminIdentity & { token: string };
export class AdminAuthError extends Error {
  constructor(readonly status: number, message: string, readonly retryAfterSeconds?: number) { super(message); }
}

const unauthorized = () => new AdminAuthError(401, "관리자 인증을 확인해 주세요.");
const digest = (value: string) => createHash("sha256").update(value).digest();
const equal = (a: string, b: string) => timingSafeEqual(digest(a), digest(b));
function read(): AuthStore {
  if (!fs.existsSync(file())) return { version: 1, account: null, sessions: [], attempts: [] };
  try {
    const value = JSON.parse(fs.readFileSync(file(), "utf8"));
    if (value?.version !== 1 || !Array.isArray(value.sessions) || !Array.isArray(value.attempts)) throw Error();
    if (value.account !== null && (!value.account || typeof value.account.username !== "string" || !/^[a-f0-9]{32}$/.test(value.account.salt) || !/^[a-f0-9]{128}$/.test(value.account.passwordHash))) throw Error();
    if (value.sessions.some((s: Session) => !s || !/^[a-f0-9]{64}$/.test(s.hash) || !Number.isFinite(s.expiresAt))) throw Error();
    if (value.attempts.some((a: Attempt) => !a || typeof a.key !== "string" || !Number.isSafeInteger(a.count) || a.count < 0 || !Number.isFinite(a.startedAt))) throw Error();
    return value as AuthStore;
  } catch { throw new AdminAuthError(503, "관리자 계정 저장소를 읽을 수 없습니다. 서버 백업을 확인해 주세요."); }
}
function save(store: AuthStore) {
  const temporary = path.join(root(), `auth-${randomBytes(12).toString("hex")}.tmp`);
  try {
    fs.writeFileSync(temporary, JSON.stringify(store), { flag: "wx", mode: 0o600 });
    fs.renameSync(temporary, file());
  } finally { if (fs.existsSync(temporary)) fs.unlinkSync(temporary); }
}
function acquireLock(lock: string): number {
  const descriptor = fs.openSync(lock, "wx", 0o600);
  try {
    fs.writeFileSync(descriptor, JSON.stringify({ version: 1, pid: process.pid, createdAt: Date.now(), nonce: randomBytes(16).toString("hex") }));
    return descriptor;
  } catch (error) { fs.closeSync(descriptor); fs.unlinkSync(lock); throw error; }
}
const locked = () => new AdminAuthError(503, "관리자 계정 요청을 처리 중입니다. 잠시 후 다시 시도해 주세요.", 2);
function recoverAbandonedLock(lock: string): number {
  // Serialize recovery separately. A second stale observer must not remove the
  // fresh lock that the first recovery just created. Normal requests still
  // contend on auth.lock; a crash during recovery itself remains fail-closed.
  const recoveryFile = path.join(root(), "auth-recovery.lock");
  let recovery: number;
  try { recovery = acquireLock(recoveryFile); } catch { throw locked(); }
  try {
    let abandoned = false;
    try {
      const metadata = JSON.parse(fs.readFileSync(lock, "utf8"));
      if (metadata.version !== 1 || !Number.isSafeInteger(metadata.pid) || metadata.pid < 1 || !Number.isFinite(metadata.createdAt) || !/^[a-f0-9]{32}$/.test(metadata.nonce)) throw Error();
      if (Date.now() - metadata.createdAt > 120_000 && Date.now() - fs.statSync(lock).mtimeMs > 120_000) {
        try { process.kill(metadata.pid, 0); }
        catch (probe) { abandoned = (probe as NodeJS.ErrnoException).code === "ESRCH"; }
      }
    } catch { /* Invalid or missing provenance is never permission to remove a lock. */ }
    if (!abandoned) throw locked();
    fs.unlinkSync(lock);
    try { return acquireLock(lock); } catch { throw locked(); }
  } finally { fs.closeSync(recovery); fs.unlinkSync(recoveryFile); }
}
// Every mutating request acquires the same OS file lock. Never steal a live
// worker's lock or treat missing/invalid ownership metadata as an expired lease.
function transaction<T>(action: (state: AuthStore) => T): T {
  fs.mkdirSync(root(), { recursive: true, mode: 0o700 });
  const lock = path.join(root(), "auth.lock");
  let handle: number;
  try { handle = acquireLock(lock); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") handle = recoverAbandonedLock(lock);
    else throw new AdminAuthError(503, "관리자 계정 저장 권한을 확인해 주세요.");
  }
  try {
    const state = read();
    const now = Date.now();
    state.sessions = state.sessions.filter(s => s.expiresAt > now);
    state.attempts = state.attempts.filter(a => a.startedAt + WINDOW_MS > now);
    try {
      const result = action(state);
      save(state);
      return result;
    } catch (error) {
      // Rejected credentials still consume a persisted rate-limit attempt.
      if (error instanceof AdminAuthError) save(state);
      throw error;
    }
  } finally {
    fs.closeSync(handle);
    fs.unlinkSync(lock);
  }
}
function credentialFields(username: unknown, password: unknown) {
  if (typeof username !== "string" || !/^[a-zA-Z0-9._@-]{3,64}$/.test(username)) throw new AdminAuthError(400, "아이디는 영문·숫자와 . _ @ - 를 사용해 3~64자로 입력해 주세요.");
  if (typeof password !== "string" || password.length < 12 || password.length > 128 || Buffer.byteLength(password, "utf8") > 512) throw new AdminAuthError(400, "비밀번호는 12~128자로 입력해 주세요.");
  return { username, password };
}
function consumeAttempt(state: AuthStore, scope: string, username: string) {
  const keys = [{ key: `${scope}:global`, max: 20 }, { key: `${scope}:` + digest(username.toLowerCase()).toString("hex"), max: 5 }];
  const now = Date.now();
  for (const { key, max } of keys) {
    const attempt = state.attempts.find(a => a.key === key);
    if (attempt && attempt.count >= max) throw new AdminAuthError(429, "시도 횟수를 초과했습니다. 15분 후 다시 시도해 주세요.", Math.max(1, Math.ceil((attempt.startedAt + WINDOW_MS - now) / 1000)));
  }
  for (const { key } of keys) {
    const attempt = state.attempts.find(a => a.key === key);
    if (attempt) attempt.count++; else state.attempts.push({ key, count: 1, startedAt: now });
  }
}
function resetAttempts(state: AuthStore, scope: string, username: string) {
  // Do not clear global limits on a successful login; otherwise another
  // username could reset a process-wide limit during an ongoing attack.
  const key = `${scope}:` + digest(username.toLowerCase()).toString("hex");
  state.attempts = state.attempts.filter(a => a.key !== key);
}
function account(username: string, password: string): Account {
  const salt = randomBytes(16).toString("hex");
  return { username, salt, passwordHash: scryptSync(password, salt, 64, HASH_OPTIONS).toString("hex"), updatedAt: new Date().toISOString() };
}
function validPassword(state: AuthStore, password: unknown) {
  if (typeof password !== "string" || password.length > 128 || !state.account) return false;
  const actual = scryptSync(password, state.account.salt, 64, HASH_OPTIONS);
  return timingSafeEqual(actual, Buffer.from(state.account.passwordHash, "hex"));
}
function issueSession(state: AuthStore): AdminSession {
  if (!state.account) throw unauthorized();
  const token = randomBytes(32).toString("hex");
  const expiresAt = Date.now() + SESSION_MS;
  state.sessions = [...state.sessions.slice(-19), { hash: digest(token).toString("hex"), expiresAt }];
  return { token, expiresAt: new Date(expiresAt).toISOString(), username: state.account.username, role: "master" };
}
function identity(state: AuthStore, token: unknown): AdminIdentity {
  if (typeof token !== "string" || !/^[a-f0-9]{64}$/.test(token) || !state.account) throw unauthorized();
  const hash = digest(token).toString("hex");
  const session = state.sessions.find(s => equal(s.hash, hash) && s.expiresAt > Date.now());
  if (!session) throw unauthorized();
  return { username: state.account.username, role: "master", expiresAt: new Date(session.expiresAt).toISOString() };
}

export function adminAuthStatus() { return { initialized: Boolean(read().account) }; }
export function setupAdmin(input: { bootstrapToken: unknown; username: unknown; password: unknown }): AdminSession {
  const result = transaction(state => {
    if (state.account) throw new AdminAuthError(409, "관리자 계정이 이미 등록되어 있습니다. 로그인해 주세요.");
    const secret = process.env.ADMIN_ACCESS_TOKEN;
    const setupCodeFile = path.join(root(), "setup-code.txt");
    const setupCode = fs.existsSync(setupCodeFile) ? fs.readFileSync(setupCodeFile, "utf8").trim() : "";
    const validSetupCode = /^[a-f0-9]{64}$/i.test(setupCode) ? setupCode : "";
    if (!secret && !validSetupCode) throw new AdminAuthError(503, "서버에 최초 등록 확인 코드가 설정되어 있지 않습니다.");
    consumeAttempt(state, "setup", "bootstrap");
    if (typeof input.bootstrapToken !== "string" || input.bootstrapToken.length > 4096) throw unauthorized();
    const matchesSecret = secret ? equal(secret, input.bootstrapToken) : false;
    const matchesCode = validSetupCode ? equal(validSetupCode, input.bootstrapToken) : false;
    if (!matchesSecret && !matchesCode) throw unauthorized();
    const fields = credentialFields(input.username, input.password);
    state.account = account(fields.username, fields.password);
    resetAttempts(state, "setup", "bootstrap");
    return issueSession(state);
  });
  // The account and first session are committed before the one-time code is
  // removed. Even if removal fails, initialized accounts reject every setup.
  try { fs.unlinkSync(path.join(root(), "setup-code.txt")); } catch { /* Already gone or storage permission issue; never reopen setup. */ }
  return result;
}
export function loginAdmin(input: { username: unknown; password: unknown }): AdminSession {
  return transaction(state => {
    if (!state.account) throw new AdminAuthError(409, "먼저 관리자 계정을 등록해 주세요.");
    const username = typeof input.username === "string" ? input.username.slice(0, 256) : "";
    consumeAttempt(state, "login", username);
    const passwordCorrect = validPassword(state, input.password);
    if (!equal(username, state.account.username) || !passwordCorrect) throw unauthorized();
    resetAttempts(state, "login", username);
    return issueSession(state);
  });
}
export function requireAdminSession(token: unknown): AdminIdentity { return identity(read(), token); }
export function changeAdminCredentials(token: unknown, input: { currentPassword: unknown; username: unknown; password: unknown }): AdminSession {
  return transaction(state => {
    const current = identity(state, token);
    consumeAttempt(state, "change", current.username);
    if (!validPassword(state, input.currentPassword)) throw new AdminAuthError(403, "현재 비밀번호가 일치하지 않습니다. 다시 확인해 주세요.");
    const fields = credentialFields(input.username, input.password);
    state.account = account(fields.username, fields.password);
    state.sessions = [];
    resetAttempts(state, "change", current.username);
    return issueSession(state);
  });
}
export function logoutAdmin(token: unknown): void {
  transaction(state => {
    identity(state, token);
    const hash = digest(token as string).toString("hex");
    state.sessions = state.sessions.filter(s => !equal(s.hash, hash));
  });
}
