<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import type { SoftwareUpdateStatus } from '../../src/app/contracts.ts';

const status = ref<SoftwareUpdateStatus>();
const connectionError = ref('');
let unsubscribe: (() => void) | undefined;
const messages: Record<SoftwareUpdateStatus['state'], string> = {
  disabled: '在线更新仅在 Windows 安装包中可用。',
  idle: '检查是否有新版本可用。',
  checking: '正在检查更新…',
  current: '当前已是最新版本。',
  available: '发现新版本。',
  downloading: '正在下载安装包…',
  downloaded: '下载完成，可以选择何时重启安装。',
  installing: '正在准备安装更新…',
};

async function connect() {
  connectionError.value = '';
  try { status.value = await window.resume.softwareUpdateStatus(); }
  catch { connectionError.value = '无法读取更新状态，请重试。'; }
}

async function run(action: 'softwareUpdateCheck' | 'softwareUpdateDownload' | 'softwareUpdateInstall') {
  connectionError.value = '';
  try { await window.resume[action](); }
  catch { connectionError.value = '无法执行更新操作，请重试。'; }
}

onMounted(() => {
  unsubscribe = window.resume.onSoftwareUpdate(value => { status.value = value; });
  void connect();
});
onUnmounted(() => unsubscribe?.());
</script>

<template>
  <section class="card settings-card">
    <h2>应用更新</h2>
    <template v-if="status">
      <p>当前版本 {{ status.currentVersion }}<template v-if="status.availableVersion"> · 可用版本 {{ status.availableVersion }}</template></p>
      <p role="status">{{ messages[status.state] }}</p>
      <el-progress v-if="status.state === 'downloading'" :percentage="status.percent ?? 0" />
      <el-button v-if="['idle', 'current', 'checking'].includes(status.state)"
        :loading="status.state === 'checking'" @click="run('softwareUpdateCheck')">检查更新</el-button>
      <el-button v-if="status.state === 'available'" type="primary" @click="run('softwareUpdateDownload')">下载更新</el-button>
      <el-button v-if="status.state === 'downloaded' || status.state === 'installing'" type="primary"
        :loading="status.state === 'installing'" @click="run('softwareUpdateInstall')">重启并安装</el-button>
      <p v-if="status.error" role="alert">{{ status.error }}</p>
    </template>
    <p v-if="connectionError" role="alert">{{ connectionError }}</p>
    <el-button v-if="!status && connectionError" @click="connect">重试</el-button>
  </section>
</template>
