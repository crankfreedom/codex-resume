<script setup lang="ts">
import { ref } from 'vue';
import type { SoftwareUpdateStatus } from '../../src/app/contracts.ts';

defineProps<{ status?: SoftwareUpdateStatus; statusError: string }>();
const emit = defineEmits<{ retry: [] }>();
const connectionError = ref('');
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

async function run(action: 'softwareUpdateCheck' | 'softwareUpdateDownload' | 'softwareUpdateInstall') {
  connectionError.value = '';
  try { await window.resume[action](); }
  catch { connectionError.value = '无法执行更新操作，请重试。'; }
}

</script>

<template>
  <section class="card settings-card" aria-label="应用更新状态">
    <template v-if="status">
      <p>当前版本 {{ status.currentVersion }}<template v-if="status.availableVersion"> · 可用版本 {{ status.availableVersion }}</template></p>
      <p v-if="status.state !== 'disabled'" class="muted">安装版启动后检查一次更新，之后可手动检查。</p>
      <p role="status">{{ messages[status.state] }}</p>
      <el-progress v-if="status.state === 'downloading'" :percentage="status.percent ?? 0" />
      <el-button v-if="['idle', 'current', 'checking'].includes(status.state)"
        :loading="status.state === 'checking'" @click="run('softwareUpdateCheck')">检查更新</el-button>
      <el-button v-if="status.state === 'available'" type="primary" @click="run('softwareUpdateDownload')">下载更新</el-button>
      <el-button v-if="status.state === 'downloaded' || status.state === 'installing'" type="primary"
        :loading="status.state === 'installing'" @click="run('softwareUpdateInstall')">重启并安装</el-button>
      <p v-if="status.error" role="alert">{{ status.error }}</p>
    </template>
    <p v-else-if="!statusError" role="status">正在读取更新状态…</p>
    <p v-if="statusError || connectionError" role="alert">{{ statusError || connectionError }}</p>
    <el-button v-if="statusError" @click="emit('retry')">重试</el-button>
  </section>
</template>
