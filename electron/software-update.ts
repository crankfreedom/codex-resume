import { app } from 'electron';
import updaterModule from 'electron-updater';
import type { SoftwareUpdateStatus } from '../src/app/contracts.ts';

export function createSoftwareUpdater(
  currentVersion: string,
  publish: (status: SoftwareUpdateStatus) => void,
  prepareInstallation: () => Promise<boolean>,
  recoverInstallation: () => void,
) {
  const enabled = app.isPackaged && process.platform === 'win32';
  let status: SoftwareUpdateStatus = { state: enabled ? 'idle' : 'disabled', currentVersion };
  let startupChecked = false;
  const updater = enabled ? updaterModule.autoUpdater : null;
  const update = (next: Partial<SoftwareUpdateStatus>) => {
    status = { ...status, ...next };
    publish(status);
  };

  if (updater) {
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = false;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.disableWebInstaller = true;
    updater.on('download-progress', ({ percent }) => {
      if (status.state === 'downloading') update({ percent: Math.max(0, Math.min(100, Math.round(percent))) });
    });
    updater.on('error', error => {
      console.error('[software-update]', error.message);
      if (status.state === 'installing') {
        recoverInstallation();
        update({ state: 'downloaded', error: '无法启动安装程序，请重试。' });
      }
    });
  }

  async function check() {
    if (!updater || !['idle', 'current', 'available'].includes(status.state)) return;
    const previousState = status.state;
    update({ state: 'checking', error: undefined });
    try {
      const result = await updater.checkForUpdates();
      if (result?.isUpdateAvailable) update({ state: 'available', availableVersion: result.updateInfo.version });
      else update({ state: 'current', availableVersion: undefined });
    } catch {
      update({ state: previousState === 'available' ? 'available' : 'idle', error: '检查更新失败，请检查网络后重试。' });
    }
  }

  return {
    status: () => status,
    check,
    // 启动后只检查一次，之后仅在用户主动点击时检查，不再定时轮询。
    checkOnStartup() {
      if (!updater || startupChecked) return;
      startupChecked = true;
      void check();
    },
    async download() {
      if (!updater || status.state !== 'available') return;
      update({ state: 'downloading', percent: 0, error: undefined });
      try {
        await updater.downloadUpdate();
        update({ state: 'downloaded', percent: undefined });
      } catch {
        update({ state: 'available', percent: undefined, error: '下载或校验失败，请检查网络后重试。' });
      }
    },
    async install() {
      if (!updater || status.state !== 'downloaded') return;
      update({ state: 'installing', error: undefined });
      try {
        if (!(await prepareInstallation())) {
          update({ state: 'downloaded' });
          return;
        }
        updater.quitAndInstall(false, true);
      } catch (error) {
        recoverInstallation();
        update({ state: 'downloaded', error: (error as Error).message });
      }
    },
  };
}
