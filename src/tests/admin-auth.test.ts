import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminAuthError, adminAuthStatus, setupAdmin, loginAdmin, requireAdminSession, changeAdminCredentials, logoutAdmin } from "../server/admin-auth";

let directory = "";
const savedRoot = process.env.BAREUN_DATA_DIR;
const savedKey = process.env.ADMIN_ACCESS_TOKEN;
const bootstrapToken = "local-test-bootstrap-only";
const username = "master.test";
const password = "test password 2026!";
const setup = () => setupAdmin({ bootstrapToken, username, password });
beforeEach(() => {
  directory = fs.mkdtempSync(path.join(os.tmpdir(), "bareun-admin-auth-"));
  process.env.BAREUN_DATA_DIR = directory;
  process.env.ADMIN_ACCESS_TOKEN = bootstrapToken;
});
afterEach(() => {
  fs.rmSync(directory, { recursive: true, force: true });
  if (savedRoot === undefined) delete process.env.BAREUN_DATA_DIR; else process.env.BAREUN_DATA_DIR = savedRoot;
  if (savedKey === undefined) delete process.env.ADMIN_ACCESS_TOKEN; else process.env.ADMIN_ACCESS_TOKEN = savedKey;
  vi.useRealTimers();
  vi.restoreAllMocks();
});
function status(fn: () => unknown) {
  try { fn(); return 200; } catch (e) { if (!(e instanceof AdminAuthError)) throw e; return e.status; }
}
describe("master administrator credentials", () => {
  it("requires the existing bootstrap secret once and stores neither passwords nor bearer tokens", () => {
    expect(adminAuthStatus()).toEqual({ initialized: false });
    expect(status(() => setupAdmin({ bootstrapToken: "wrong", username, password }))).toBe(401);
    expect(adminAuthStatus().initialized).toBe(false);
    const session = setup();
    expect(adminAuthStatus().initialized).toBe(true);
    expect(requireAdminSession(session.token).username).toBe(username);
    const raw = fs.readFileSync(path.join(directory, "admin/auth.json"), "utf8");
    expect(raw).not.toContain(password);
    expect(raw).not.toContain(bootstrapToken);
    expect(raw).not.toContain(session.token);
    expect(JSON.parse(raw).account.passwordHash).toMatch(/^[a-f0-9]{128}$/);
    expect(status(setup)).toBe(409);
  });
  it("fails closed with no bootstrap secret, weak credentials, or damaged storage", () => {
    delete process.env.ADMIN_ACCESS_TOKEN;
    expect(status(setup)).toBe(503);
    process.env.ADMIN_ACCESS_TOKEN = bootstrapToken;
    expect(status(() => setupAdmin({ bootstrapToken, username: "a", password }))).toBe(400);
    expect(status(() => setupAdmin({ bootstrapToken, username, password: "short" }))).toBe(400);
    fs.writeFileSync(path.join(directory, "admin/auth.json"), "invalid");
    expect(status(setup)).toBe(503);
    expect(status(adminAuthStatus)).toBe(503);
  });
  it("accepts a private one-time setup code and removes it after successful registration", () => {
    delete process.env.ADMIN_ACCESS_TOKEN;
    fs.mkdirSync(path.join(directory, "admin"));
    const setupCodeFile = path.join(directory, "admin/setup-code.txt");
    const code = "a2".repeat(32);
    fs.writeFileSync(setupCodeFile, code + "\r\n");
    expect(status(() => setupAdmin({ bootstrapToken: "wrong", username, password }))).toBe(401);
    expect(fs.existsSync(setupCodeFile)).toBe(true);
    const session = setupAdmin({ bootstrapToken: code, username, password });
    expect(requireAdminSession(session.token).username).toBe(username);
    expect(fs.existsSync(setupCodeFile)).toBe(false);
    expect(status(() => setupAdmin({ bootstrapToken: code, username, password }))).toBe(409);
    expect(fs.readFileSync(path.join(directory, "admin/auth.json"), "utf8")).not.toContain(code);
  });
  it("authenticates exact credentials, expires sessions after two hours, and revokes logout", () => {
    setup();
    expect(status(() => loginAdmin({ username: "somebody", password }))).toBe(401);
    expect(status(() => loginAdmin({ username, password: "wrong" }))).toBe(401);
    const session = loginAdmin({ username, password });
    expect(status(() => requireAdminSession(session.token))).toBe(200);
    expect(status(() => requireAdminSession(bootstrapToken))).toBe(401);
    logoutAdmin(session.token);
    expect(status(() => requireAdminSession(session.token))).toBe(401);
    const next = loginAdmin({ username, password });
    vi.useFakeTimers();
    vi.setSystemTime(Date.parse(next.expiresAt));
    expect(status(() => requireAdminSession(next.token))).toBe(401);
  });
  it("persists login throttling so module reloads or username casing cannot bypass it", async () => {
    setup();
    for (let i = 0; i < 5; i++) expect(status(() => loginAdmin({ username: i % 2 ? username.toUpperCase() : username, password: "wrong" }))).toBe(401);
    vi.resetModules();
    const reloaded = await import("../server/admin-auth");
    expect(() => reloaded.loginAdmin({ username, password })).toThrow("시도 횟수");
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 15 * 60 * 1000 + 1);
    expect(reloaded.loginAdmin({ username, password }).username).toBe(username);
  });
  it("limits attempts globally across invented usernames", () => {
    setup();
    for (let i = 0; i < 20; i++) expect(status(() => loginAdmin({ username: "invented" + i, password: "wrong" }))).toBe(401);
    expect(status(() => loginAdmin({ username: "newname", password: "wrong" }))).toBe(429);
  });
  it("requires the current password to rename the account and revokes every old session", () => {
    const original = setup();
    const second = loginAdmin({ username, password });
    expect(status(() => changeAdminCredentials(original.token, { currentPassword: "wrong", username: "new.master", password: "new password 2026!" }))).toBe(403);
    expect(requireAdminSession(second.token).username).toBe(username);
    const changed = changeAdminCredentials(original.token, { currentPassword: password, username: "new.master", password: "new password 2026!" });
    expect(status(() => requireAdminSession(original.token))).toBe(401);
    expect(status(() => requireAdminSession(second.token))).toBe(401);
    expect(requireAdminSession(changed.token).username).toBe("new.master");
    expect(status(() => loginAdmin({ username, password }))).toBe(401);
    expect(loginAdmin({ username: "new.master", password: "new password 2026!" }).role).toBe("master");
  });
  it("refuses concurrent writes rather than overwriting an existing setup", () => {
    fs.mkdirSync(path.join(directory, "admin"));
    fs.writeFileSync(path.join(directory, "admin/auth.lock"), "");
    expect(status(setup)).toBe(503);
    expect(fs.existsSync(path.join(directory, "admin/auth.json"))).toBe(false);
  });
  it("recovers only a stale lock with valid provenance and a confirmed dead owner", () => {
    fs.mkdirSync(path.join(directory, "admin"));
    const lock = path.join(directory, "admin/auth.lock");
    const age = Date.now() - 180_000;
    fs.writeFileSync(lock, JSON.stringify({ version: 1, pid: 12345, createdAt: age, nonce: "ab".repeat(16) }));
    fs.utimesSync(lock, new Date(age), new Date(age));
    const probe = vi.spyOn(process, "kill").mockImplementation(() => { throw Object.assign(new Error("not running"), { code: "ESRCH" }); });
    expect(setup().username).toBe(username);
    expect(probe).toHaveBeenCalledWith(12345, 0);
    expect(fs.existsSync(lock)).toBe(false);
    expect(fs.existsSync(path.join(directory, "admin/auth-recovery.lock"))).toBe(false);
  });
  it("does not steal live, recent, or malformed locks", () => {
    fs.mkdirSync(path.join(directory, "admin"));
    const lock = path.join(directory, "admin/auth.lock");
    const age = Date.now() - 180_000;
    const probe = vi.spyOn(process, "kill").mockReturnValue(true);
    const valid = JSON.stringify({ version: 1, pid: process.pid, createdAt: age, nonce: "ab".repeat(16) });
    fs.writeFileSync(lock, valid); fs.utimesSync(lock, new Date(age), new Date(age));
    expect(status(setup)).toBe(503);
    expect(fs.readFileSync(lock, "utf8")).toBe(valid);
    probe.mockImplementation(() => { throw Object.assign(new Error("not running"), { code: "ESRCH" }); });
    fs.writeFileSync(lock, JSON.stringify({ version: 1, pid: 12345, createdAt: Date.now(), nonce: "ab".repeat(16) }));
    expect(status(setup)).toBe(503);
    fs.writeFileSync(lock, "{}"); fs.utimesSync(lock, new Date(age), new Date(age));
    expect(status(setup)).toBe(503);
    expect(fs.readFileSync(lock, "utf8")).toBe("{}");
  });
});
