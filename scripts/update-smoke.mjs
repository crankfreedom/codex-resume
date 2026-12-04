import { _electron as electron, expect } from '@playwright/test';
import { strict as assert } from 'node:assert';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { AppDatabase } from '../src/app/database.ts';

const [executable, expectedVersion] = process.argv.slice(2);
if (!executable || !expectedVersion) throw new Error('用法：node scripts/update-smoke.mjs <旧版目录包 exe> <线上新版版本>');

const testDirectory = mkdtempSync(join(tmpdir(), 'codex-resume-update-'));
const dataDirectory = join(testDirectory, 'data');
const databasePath = join(dataDirectory, 'resume.sqlite');
const codexHome = join(testDirectory, 'codex');
mkdirSync(codexHome);
const seed = new AppDatabase(databasePath);
seed.setSettings({ ...seed.settings(), pipe: `\\\\.\\pipe\\codex-resume-update-test-${process.pid}`, pollSeconds: 23 });
seed.close();

const env = { ...process.env, CODEX_RESUME_DATA_DIR: dataDirectory, CODEX_HOME: codexHome, LOCALAPPDATA: testDirectory };
delete env.ELECTRON_RUN_AS_NODE;
const instance = await electron.launch({ executablePath: resolve(executable), env, timeout: 60000 });
instance.process().stderr.on('data', chunk => {
  if (String(chunk).includes('[software-update]')) process.stderr.write(chunk);
});
try {
  const page = await instance.firstWindow();
  const updateBanner = page.locator('main > .software-update-banner');
  await expect(updateBanner).toContainText(`有新版本可用 · v${expectedVersion}`, { timeout: 30000 });
  await updateBanner.getByRole('button', { name: '查看更新' }).click();
  const panel = page.getByRole('region', { name: '应用更新状态' });
  await expect(panel.getByText(`可用版本 ${expectedVersion}`, { exact: false })).toBeVisible({ timeout: 30000 });
  const download = panel.getByRole('button', { name: '下载更新' });
  await expect(download).toBeVisible();
  await download.click();
  const install = panel.getByRole('button', { name: '重启并安装' });
  await expect(install.or(panel.getByRole('alert'))).toBeVisible({ timeout: 600000 });
  assert.equal(await panel.getByRole('alert').count(), 0, await panel.getByRole('alert').allTextContents());

  // 替换原生对话框和安装器入口，保留真实更新下载与监控退出，避免修改本机安装。
  await instance.evaluate(({ app, dialog }) => {
    const { createRequire } = process.getBuiltinModule('node:module');
    const { join } = process.getBuiltinModule('node:path');
    const updater = createRequire(join(app.getAppPath(), 'package.json'))('electron-updater').autoUpdater;
    if (updater.autoInstallOnAppQuit) throw new Error('普通退出仍会自动安装');
    globalThis.updateTest = { response: 0, installCalls: 0 };
    dialog.showMessageBox = async () => ({ response: globalThis.updateTest.response });
    updater.quitAndInstall = () => { globalThis.updateTest.installCalls++; };
  });
  await install.click();
  await expect.poll(() => page.evaluate(() => window.resume.softwareUpdateStatus()).then(status => status.state)).toBe('downloaded');
  assert.equal(await instance.evaluate(() => globalThis.updateTest.installCalls), 0);
  assert.equal((await page.evaluate(() => window.resume.snapshot())).runtime.state, 'running');

  await instance.evaluate(() => { globalThis.updateTest.response = 1; });
  await install.click();
  await expect.poll(() => instance.evaluate(() => globalThis.updateTest.installCalls), { timeout: 45000 }).toBe(1);
  const db = new DatabaseSync(databasePath, { readOnly: true });
  try {
    assert.ok(db.prepare("SELECT id FROM events WHERE type = 'worker_stopped'").get());
    assert.equal(JSON.parse(db.prepare('SELECT value FROM settings WHERE id = 1').get().value).pollSeconds, 23);
  } finally { db.close(); }
  console.log(`通过：线上 ${expectedVersion} 下载和完整性校验，取消安装，确认后监控安全退出。`);
} finally {
  await instance.close();
}
