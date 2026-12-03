import { contextBridge, ipcRenderer } from 'electron';
import type { Bridge, Snapshot, Command } from '../src/app/contracts.ts';

const bridge: Bridge = {
  snapshot: () => ipcRenderer.invoke('resume:snapshot'),
  command: (command: Command) => ipcRenderer.invoke('resume:command', command),
  onSnapshot(callback) {
    const listener = (_: unknown, value: Snapshot) => callback(value);
    ipcRenderer.on('resume:update', listener);
    return () => ipcRenderer.removeListener('resume:update', listener);
  },
  query: query => ipcRenderer.invoke('resume:query', query),
  exportEvents: filter => ipcRenderer.invoke('resume:export', filter),
  openDataDirectory: () => ipcRenderer.invoke('resume:directory'),
  softwareUpdateStatus: () => ipcRenderer.invoke('resume:software-update-status'),
  softwareUpdateCheck: () => ipcRenderer.invoke('resume:software-update-check'),
  softwareUpdateDownload: () => ipcRenderer.invoke('resume:software-update-download'),
  softwareUpdateInstall: () => ipcRenderer.invoke('resume:software-update-install'),
  onSoftwareUpdate(callback) {
    const listener = (_: unknown, value: Parameters<typeof callback>[0]) => callback(value);
    ipcRenderer.on('resume:software-update', listener);
    return () => ipcRenderer.removeListener('resume:software-update', listener);
  },
  quit: () => ipcRenderer.invoke('resume:quit'),
};
contextBridge.exposeInMainWorld('resume', bridge);
