<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { useLibrary, useLocalData, useMonitor } from './store.ts';
import DataRegion from './DataRegion.vue';
import ManualPage from './ManualPage.vue';
import AppearanceSettings from './AppearanceSettings.vue';
import QuotaCheckSettings from './QuotaCheckSettings.vue';
import TaskEditor from './TaskEditor.vue';
import TemplatesPage from './TemplatesPage.vue';
import ResetCardsPage from './ResetCardsPage.vue';
import TaskPolicyFields from './TaskPolicyFields.vue';
import { defaultTaskConfig } from '../../src/app/task-policy.ts';
import HistoryPage from './HistoryPage.vue';
import InspectionPanel from './InspectionPanel.vue';
import LocalDataSettings from './LocalDataSettings.vue';
import SoftwareUpdatePage from './SoftwareUpdatePage.vue';
import { version as appVersion } from '../../package.json';
import { defaultSettings } from '../../src/app/contracts.ts';
import { formatDataTime, readableEvent } from '../../src/app/event-data.ts';
import logoUrl from '../../resources/icons/logo.png?url';
import type { ManagedTask, Settings, SoftwareUpdateStatus, ThreadSummary } from '../../src/app/contracts.ts';

const store = useMonitor();
const library = useLibrary();
const localData = useLocalData();
const page = ref('overview');
const softwareUpdate = ref<SoftwareUpdateStatus>();
const softwareUpdateError = ref('');
const search = ref('');
const now = ref(Date.now());
const selected = ref<ThreadSummary | null>(null);
const detailId = ref<string | null>(null);
const prompt = ref('继续完成本会话中用户已授权且尚未完成的任务。先检查当前进度，接着推进剩余工作；遵守原会话的约束和审批要求。完成后汇报结果。');
const maxResumes = ref(3);
const consent = ref(false);
const newPolicy=ref(defaultTaskConfig());
const templateId=ref('');
function useTemplate(id:string){const row=library.rows.find(t=>t.id===id);if(row)prompt.value=row.body;}
const settings = ref<Settings>({ ...defaultSettings, quotaCheck: { ...defaultSettings.quotaCheck }, appearance: { ...defaultSettings.appearance } });
const s = computed(() => store.snapshot);
const displayQuota = computed(() => store.displayQuota);
const tasks = computed(() => store.tasks);
const detail = computed(() => tasks.value.find(t => t.id === detailId.value));
const active = computed(() => store.active);
const waiting = computed(() => store.waiting);
const attention = computed(() => store.attention);
const threads = computed(() => store.threads.filter(t => `${t.title} ${t.cwd}`.toLowerCase().includes(search.value.toLowerCase())));
const phaseLabels: Record<string, string> = { observing: '观察中', waiting_quota: '等待额度', sending: '正在投递', verifying: '核对续跑', completed: '已完成', suspended: '需要处理', send_uncertain: '发送待核对' };
const phaseLabel = (task: ManagedTask) => task.phase === 'verifying'
  ? task.sentTurnId ? '已续跑，等待完成' : '等待投递回执'
  : phaseLabels[task.phase];
const eventLabels: Record<string, string> = {
  task_created:'创建托管',task_archived:'历史归档',config_revised:'配置已修订',authorization_confirmed:'重新确认授权',policy_waiting:'等待时段或槽位',task_expired:'托管已到期',observe_recovery_detected:'仅观察：已确认恢复（应用内）',observe_recovery_ready:'仅观察：允许时段恢复提醒',delivery_turn_finished:'投递轮次已结束',send_cancelled_before_dispatch:'派发前已取消',
  worker_started: '监控进程启动', worker_stopped: '监控进程停止', monitoring_enabled: '已开启托管', monitoring_paused: '已暂停托管',
  desktop_disconnected: 'Codex 连接中断', desktop_reconnected: 'Codex 已重新连接', observing_completed_session: '会话空闲，继续观察',
  quota_stop_detected: '检测到服务端额度错误', quota_checked: '已复查真实额度', send_intent_persisted: '发送意图已落盘',
  resume_submitted: '已向原会话提交续跑', completed: '续跑已完成', suspended: '托管停止', send_uncertain: '发送结果不确定',
  goal_observing: '续跑轮次结束，继续观察 Goal', settings_updated: '设置已保存', task_removed: '已移除托管记录', read_retry: '读取失败，等待重试', next_quota_cycle: '等待下一轮额度恢复',
  thread_state_observed: '会话状态变化（含错误识别依据）', resume_preflight_passed: '发送前检查通过', resume_receipt_matched: '已匹配续跑轮次',
};
const threadStatusLabels: Record<string, string> = {
  active: '运行中', idle: '空闲', systemError: '会话出错', notLoaded: '未加载', unknown: '状态未知',
};
const reasonLabels: Record<string, string> = {
  observe_only:'仅观察，禁止自动发送',expired:'托管已到期',outside_window:'等待允许投递时段',queue_full:'等待投递槽位',
  completed: '当前任务已完成',
  goal_continues: 'Goal 尚未结束，继续观察', goal_changed_or_cleared: 'Goal 已变化或被清除，请重新确认托管',
  goal_paused: 'Goal 已主动暂停，等待人工处理', goal_blocked: 'Goal 受阻，等待人工处理', goal_budget_limited: 'Goal 预算已耗尽，等待人工处理',
  goal_state_unavailable: '无法确认当前 Goal 状态，投递已停止', goal_complete: 'Goal 已结束，投递已停止',
  task_not_completed: '当前任务尚未完成，请重新确认托管', resume_limit_reached: '已达到自动续跑次数上限', thread_changed_since_resume: '续跑后出现其他轮次，请重新确认托管',
  awaiting_actual_quota_event: '尚未出现真实额度错误，保持观察', quota_unknown: '额度信息不完整', quota_blocked: '额度尚未恢复', quota_available: '额度可用',
  manual_activity_or_approval: '检测到人工操作或审批等待', thread_changed_since_block: '等待期间会话已产生新轮次',
  account_changed: '账号已变化，请重新确认托管', last_turn_not_quota_failure: '最新轮次不是额度错误',
  approval_or_input_pending: '等待用户输入或审批', send_response_uncertain: '发送响应未确定，请只核对回执',
  restart_during_send: '进程在发送期间重启，请核对回执', receipt_not_found_no_automatic_resend: '未找到回执，自动补发已停止',
  historical_delivery_ended: '已从本机历史确认续跑轮次结束，托管已暂停',
  resumed_turn_failed_or_interrupted: '续跑失败、被中断或已达到续跑上限', no_longer_quota_failure: '目标已不再因额度停止',
  monitoring_paused_before_send: '发送前托管已暂停', thread_identity_changed: '目标会话身份变化',
};
const reason = (value?: string) => value ? reasonLabels[value] ?? value : '';
const time = (value?: number | null) => value ? formatDataTime(value) : '—';
const remaining = (used?: number | null) => typeof used === 'number' && Number.isFinite(used) ? Math.max(0, Math.round(100 - used)) : null;
const until = (value?: number | null) => {
  if (!value) return '恢复时间未知';
  const minutes = Math.ceil((value * 1000 - now.value) / 60000);
  return minutes <= 0 ? '已到预计时间，等待复查' : minutes < 60 ? `${minutes} 分钟后恢复`
    : minutes >= 1440 ? `${Math.floor(minutes / 1440)} 天 ${Math.floor(minutes % 1440 / 60)} 小时后恢复` : `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分钟后恢复`;
};
const heartbeat = computed(() => s.value?.runtime.state === 'running' && now.value - (s.value.runtime.heartbeatAt ?? 0) < 12000);
const headings: Record<string, [string, string]> = {
  overview: ['运行总览', '额度恢复后，让未完成的任务继续向前。'], tasks: ['托管任务', '选择原会话，按你确认的规则等待与续跑。'],
  events: ['运行记录', '保留额度变化与续跑过程，相同额度检查合并显示。'], settings: ['应用设置', '配置本机监控与桌面行为。'],
  templates: ['提示词模板', '保存本地模板，创建托管时复制并确认正文。'],
  history: ['历史归档与检索', '按任务检查生命周期、投递周期与历史事件。'],
  resetCards: ['重置卡', '查看真实卡片明细，为指定卡片预约一次明确的兑换。'],
  updates: ['应用更新', '查看版本并选择何时下载和安装。'],
  guide: ['使用说明', '了解数据从哪里来、何时更新，以及每一次自动续跑的条件。'],
};
const navItems = [{ id: 'overview', icon: '◫', name: '运行总览' }, { id: 'tasks', icon: '▤', name: '托管任务' }, { id: 'resetCards', icon: '☰', name: '重置卡' }, { id: 'events', icon: '≡', name: '运行记录' }, {id:'history',icon:'◷',name:'历史归档'}, {id:'templates',icon:'✎',name:'提示词模板'}, { id: 'settings', icon: '⚙', name: '应用设置' }, { id: 'updates', icon: '↑', name: '应用更新' }, { id: 'guide', icon: '?', name: '使用说明' }];
watch([page, () => !!s.value && s.value.runtime.state !== 'starting'], async ([value, ready]) => {
  if (value === 'settings' && ready && s.value) settings.value = JSON.parse(JSON.stringify(s.value.settings));
  await nextTick(); window.scrollTo({ top: 0 });
});
watch(() => store.error, value => { if (value) ElMessage.error(value); });
watch(() => localData.error, value => { if (value) ElMessage.error(value); });
let timer: ReturnType<typeof setInterval>;
let updateRevision = 0;
let unsubscribeUpdate: (() => void) | undefined;
async function loadSoftwareUpdate() {
  const revision = ++updateRevision;
  softwareUpdateError.value = '';
  try {
    const status = await window.resume.softwareUpdateStatus();
    if (revision === updateRevision) softwareUpdate.value = status;
  } catch {
    if (revision === updateRevision) softwareUpdateError.value = '无法读取更新状态，请重试。';
  }
}
onMounted(() => {
  void store.start();
  timer = setInterval(() => { now.value = Date.now(); }, 1000);
  unsubscribeUpdate = window.resume.onSoftwareUpdate(status => {
    updateRevision++;
    softwareUpdate.value = status;
    softwareUpdateError.value = '';
  });
  void loadSoftwareUpdate();
});
onUnmounted(() => { clearInterval(timer); store.stop(); unsubscribeUpdate?.(); });
let templateSelection = 0;
async function loadTemplates(applyDefault = false) {
  const threadId = selected.value?.id;
  if (!threadId) return;
  const selection = ++templateSelection;
  const originalPrompt = prompt.value;
  if (await library.templates.load() && selected.value?.id === threadId && selection === templateSelection
      && applyDefault && prompt.value === originalPrompt) {
    templateId.value = library.defaultTemplate?.id ?? ''; useTemplate(templateId.value); consent.value = false;
  }
}
function choose(thread: ThreadSummary) {
  selected.value = thread; consent.value = false; newPolicy.value = defaultTaskConfig(); templateId.value = '';
  void loadTemplates(true);
}
async function add() {
  if (!selected.value || !consent.value) return;
  if (await store.command({ type: 'add', targetThreadId: selected.value.id, prompt: prompt.value, maxResumes: maxResumes.value,config:newPolicy.value })) {
    selected.value = null; ElMessage.success(newPolicy.value.mode==='observe'?'已开始仅观察；不会自动发送':'已开始托管；仅在真实额度错误后自动续跑');
  }
}
async function toggle(task:ManagedTask) {
  if(task.enabled){await store.command({type:'toggle',id:task.id,enabled:false});return;}
  try {
    await ElMessageBox.confirm(`目标：${task.title} / ${task.targetThreadId}\n模式：${task.config.mode==='auto'?'自动续跑':'仅观察'}；累计上限 ${task.resumeCount}/${task.maxResumes}；修订 ${task.config.revision}\n提示词：${task.prompt}\n时间与优先级策略：${JSON.stringify({expiresAt:task.config.expiresAt,window:task.config.window,priority:task.config.priority})}`, '确认当前配置与授权', {confirmButtonText:'确认继续托管',cancelButtonText:'取消'});
    await store.command({type:'toggle',id:task.id,enabled:true,confirmedRevision:task.config.revision});
  } catch {/* 取消 */}
}
async function remove(task: ManagedTask) {
  try {
    await ElMessageBox.confirm('移除本地托管记录，事件日志会保留。', '移除托管', { confirmButtonText: '移除', cancelButtonText: '取消', type: 'warning' });
    await store.command({ type: 'remove', id: task.id });
  } catch { /* 用户取消 */ }
}
async function exportEvents() {
  if (await localData.exportEvents()) ElMessage.success('事件已导出');
}
async function saveSettings() {
  const appearance = { ...(s.value?.settings.appearance ?? defaultSettings.appearance) };
  if (await store.command({ type: 'settings', value: { ...settings.value, appearance } })) ElMessage.success('设置已保存');
}
</script>

<template>
  <div class="shell">
    <aside class="sidebar">
      <div class="brand"><img class="brand-symbol brand-image" :src="logoUrl" alt="Codex Resume Logo"><div>Codex Resume<small>本地任务续跑助手</small></div></div>
      <div class="nav-caption">工作空间</div>
      <nav><button v-for="item in navItems" :key="item.id" :class="{ selected: page === item.id }" @click="page = item.id"><span>{{ item.icon }}</span>{{ item.name }}<b v-if="item.id === 'tasks' && active.length">{{ active.length }}</b></button></nav>
      <div class="sidebar-bottom"><div class="local-badge"><span class="dot" :class="{ good: heartbeat }"></span>{{ store.initializing ? '正在加载监控状态' : heartbeat ? '监控进程运行中' : '监控进程未就绪' }}</div><p>数据仅保存在本机<br>关闭窗口后可在托盘继续运行</p><div class="version">DESKTOP <span>v{{ appVersion }}</span></div></div>
    </aside>
    <main>
      <header><div><div class="eyebrow">CODEX / {{ page === 'settings' ? 'PREFERENCES' : 'WORKSPACE' }}</div><h1>{{ headings[page]?.[0] }}</h1><p>{{ headings[page]?.[1] }}</p></div><div class="header-actions"><span class="connection-pill" :class="{ connected: s?.connection.state === 'connected' }"><i class="dot"></i>{{ store.initializing ? '数据加载中' : s?.connection.state === 'connected' ? 'Codex 已连接' : s?.connection.state === 'connecting' ? '连接中' : 'Codex 未连接' }}</span><el-button :loading="store.isPending('refresh')" @click="store.command({ type: 'refresh' })">立即检查</el-button><el-button :loading="store.isPending('refreshStatus')" @click="store.command({ type: 'refreshStatus' })">刷新状态（只读）</el-button></div></header>
      <div v-if="softwareUpdate?.availableVersion" class="software-update-banner">
        <strong role="status">{{ softwareUpdate.state === 'downloaded' ? '已下载更新' : '有新版本可用' }} · v{{ softwareUpdate.availableVersion }}</strong>
        <el-button v-if="page !== 'updates'" type="primary" @click="page = 'updates'">查看更新</el-button>
      </div>
      <div v-if="s?.connection.state === 'disconnected'" class="connection-alert"><span>连接等待</span>{{ s.connection.message }}<small>请保持 Codex 桌面 App 打开；应用会自动重连。</small></div>
      <div v-if="!heartbeat && s?.runtime.state === 'stopped'" class="connection-alert">{{ s.runtime.message }}。监控已停止，发送中的任务会等待核对。</div>

      <p class="footnote">立即检查可能按已授权规则续跑；只读刷新不推进任务，自动监控独立运行。</p>
      <template v-if="page === 'overview'">
        <p v-if="!store.loading.quota" class="footnote">额度读取 {{ time(displayQuota?.checkedAt) }} · {{ now-(displayQuota?.checkedAt ?? 0) > (s?.settings.quotaCheck.intervalSeconds ?? 600)*1000 ? '已过期' : '仅代表读取时状态' }}；下次自动额度检查 {{ time(s?.nextQuotaCheckAt) }}</p><section class="quota-grid">
          <article v-for="(label, index) in ['5 小时额度', '每周额度']" :key="label" class="card quota-card"><div class="card-label">{{ label }}<span>剩余可用</span></div><DataRegion :loading="store.loading.quota" :error="store.snapshotError" :label="label" size="small" @retry="store.start()"><div class="quota-value">{{ remaining(displayQuota?.windows[index]?.usedPercent) ?? '—' }}<span v-if="remaining(displayQuota?.windows[index]?.usedPercent) !== null">%</span></div><el-progress :percentage="remaining(displayQuota?.windows[index]?.usedPercent) ?? 0" :show-text="false" :stroke-width="7" :color="(remaining(displayQuota?.windows[index]?.usedPercent) ?? 0) < 15 ? '#db8d37' : '#138575'" /><div class="quota-foot">{{ displayQuota ? until(displayQuota.windows[index]?.resetsAt) : '等待服务端额度信息' }}<span>{{ displayQuota?.windows[index]?.resetsAt ? time(displayQuota.windows[index]!.resetsAt! * 1000).slice(5) : '' }}</span></div></DataRegion></article>
          <article class="card status-card"><div class="card-label">当前托管<span class="tiny-tag">LIVE</span></div><DataRegion :loading="store.loading.tasks" :error="store.snapshotError" label="托管统计" size="small" @retry="store.start()"><div class="quota-value">{{ active.length }}<span>个会话</span></div><div class="status-breakdown"><span><i class="dot good"></i>{{ active.length - waiting.length }} 观察 / 核对</span><span><i class="dot amber"></i>{{ waiting.length }} 等待额度</span></div><p>最近检查 {{ time(s?.connection.checkedAt).split(' ')[1] ?? '—' }}</p></DataRegion></article>
        </section>
        <div class="section-heading"><h2>托管中的会话 <span>{{ active.length }}</span></h2><button class="text-button" @click="page = 'tasks'">管理任务 →</button></div>
        <section class="card task-section"><DataRegion :loading="store.loading.tasks" :error="store.snapshotError" label="托管中的会话" @retry="store.start()"><div v-if="!active.length" class="empty"><div class="empty-icon">↻</div><h3>把等待的时间交给这里</h3><p>选择一个 Codex 会话。因额度停止时自动等待，<br>服务端确认恢复后，在原会话继续。</p><el-button type="primary" @click="page = 'tasks'">＋ 选择会话托管</el-button></div><div v-for="task in active" :key="task.id" class="task-row"><div class="task-avatar">C</div><div class="task-main"><h3>{{ task.title }}</h3><p>{{ task.targetThreadId.slice(0, 18) }}… · 已续跑 {{ task.resumeCount }} / {{ task.maxResumes }} 次</p></div><span class="phase" :class="task.phase">{{ phaseLabel(task) }}</span><el-button text @click="detailId = task.id">详情</el-button><el-button @click="store.command({ type: 'toggle', id: task.id, enabled: false })">暂停托管</el-button></div></DataRegion></section>
        <div class="lower-grid"><section class="card flow-card"><div class="section-heading"><h2>自动续跑如何工作</h2><span class="muted">原会话 · 本地执行</span></div><div class="flow"><div><b>01</b><strong>识别额度停止</strong><small>读取服务端错误</small></div><i>→</i><div><b>02</b><strong>等待真实恢复</strong><small>同时检查两类额度</small></div><i>→</i><div><b>03</b><strong>原会话续跑</strong><small>保存意图并核对回执</small></div></div></section><section class="card attention-card"><DataRegion :loading="store.loading.tasks" :error="store.snapshotError" label="需要关注的任务" size="small" @retry="store.start()"><h2>需要关注 <span>{{ attention.length }}</span></h2><p v-if="!attention.length">暂无需要处理的任务</p><button v-for="task in attention.slice(0, 2)" :key="task.id" class="attention-item" @click="detailId = task.id">{{ task.title }}<small>{{ reason(task.reason) }}</small></button><small class="muted">人工操作、审批等待与不确定发送会停止托管。</small></DataRegion></section></div>
        <section class="card settings-card"><InspectionPanel /></section><div class="footnote">本地运行 · 服务端额度复查 · 仅恢复用户授权的原会话</div>
      </template>

      <template v-if="page === 'tasks'">
        <section class="card managed-card"><DataRegion :loading="store.loading.tasks" :error="store.snapshotError" label="托管记录" @retry="store.start()"><div class="section-heading"><h2>托管记录 <span>{{ tasks.length }}</span></h2><small class="muted">本助手槽位 {{ s?.queue?.held ?? 0 }} / {{ s?.queue?.enabled ? s.queue.limit : '不限' }} · 不控制人工或 Goal 自主轮次</small></div><div v-if="!tasks.length" class="small-empty">还没有托管记录，从下方选择会话开始。</div><div v-for="task in tasks" :key="task.id" class="task-row"><div class="task-avatar">C</div><div class="task-main"><h3>{{ task.title }}</h3><p>{{ reason(task.reason) || (task.enabled ? '按规则观察原会话' : '托管已停止') }} · {{ task.config.mode==='observe'?'仅观察':'自动续跑' }} · 续跑 {{ task.resumeCount }} / {{ task.maxResumes }}</p><small v-if="task.lastError" class="error-text">{{ task.lastError }}</small></div><div class="queue-actions"><small>{{ ['高','普通','低'][task.config.priority] }} · 顺序 {{ task.queuePosition }} · {{ task.slotHeld?'占槽':'未占槽' }}</small><el-button text @click="store.command({type:'reorder',id:task.id,direction:'up'})">上移</el-button><el-button text @click="store.command({type:'reorder',id:task.id,direction:'down'})">下移</el-button><TaskEditor :task="task"/></div><span class="phase" :class="task.phase">{{ !task.enabled && !['completed','suspended','send_uncertain'].includes(task.phase) ? '已暂停' : phaseLabel(task) }}</span><el-button text @click="detailId = task.id">详情</el-button><el-button v-if="!['completed','send_uncertain'].includes(task.phase) && (task.phase!=='suspended' || task.config.requiresConfirmation)" :loading="store.busy" @click="toggle(task)">{{ task.enabled ? '暂停托管' : '继续托管' }}</el-button><el-button v-if="!task.enabled" text @click="remove(task)">移除</el-button></div></DataRegion></section>
        <div class="section-heading"><h2>从 Codex 选择会话</h2><el-input v-model="search" placeholder="搜索会话名称或目录" clearable class="search" /></div><section class="card thread-list"><DataRegion :loading="store.loading.threads" :error="store.snapshotError" label="Codex 会话列表" @retry="store.start()"><div v-if="!threads.length" class="empty compact"><div class="empty-icon">▤</div><h3>{{ s?.connection.state === 'connected' ? '没有匹配的本机会话' : '连接 Codex 后显示会话' }}</h3><p>显示本机最近 50 条及置顶会话，可通过顶部刷新更新。</p></div><div v-for="thread in threads" :key="thread.id" class="thread-row"><div class="task-avatar subtle">↗</div><div class="task-main"><h3>{{ thread.title }}</h3><p>{{ thread.cwd || thread.id }}</p></div><span class="muted thread-status">{{ threadStatusLabels[thread.status] ?? thread.status }}</span><el-button :disabled="tasks.some(t => t.targetThreadId === thread.id && t.enabled) || store.busy" @click="choose(thread)">{{ tasks.some(t => t.targetThreadId === thread.id && t.enabled) ? '已托管' : '托管会话' }}</el-button></div></DataRegion></section>
      </template>

      <template v-if="page === 'events'"><div class="section-heading"><h2>最近事件 <span>{{ s?.events.length ?? 0 }}</span></h2><el-button :loading="localData.exporting" @click="exportEvents">导出 JSONL</el-button></div><section class="card event-list"><DataRegion :loading="store.loading.events" :error="store.snapshotError" label="最近事件" @retry="store.start()"><div v-if="!s?.events.length" class="small-empty">暂无运行记录</div><div v-for="event in s?.events" :key="event.id" class="event-row"><span class="event-dot" :class="event.type"></span><div><h3>{{ eventLabels[event.type] ?? event.type }}<code>#{{ event.id }}</code></h3><p>{{ event.taskName ?? (event.taskId ? tasks.find(t => t.id === event.taskId)?.title ?? event.taskId.slice(0, 8) : '应用') }}<span v-if="event.details.reason"> · {{ reason(String(event.details.reason)) }}</span></p><p v-if="event.type === 'quota_checked' && Number(event.details.checkCount) > 1" class="muted">合并 {{ event.details.checkCount }} 次相同检查 · 最近检查 {{ time(Number(event.details.lastCheckedAt)) }}</p><details><summary>查看详情</summary><pre>{{ JSON.stringify(readableEvent(event).details, null, 2) }}</pre></details></div><time>{{ time(event.time) }}</time></div></DataRegion></section><p class="footnote">显示最近 150 条事件；相同额度快照按十分钟分段合并，保留次数及起止时间，额度变化立即记录。事件和发送记录保存在本机 SQLite 数据库中。</p></template>

      <template v-if="page === 'settings'"><section class="card settings-card"><DataRegion :loading="store.loading.settings" :error="store.snapshotError" label="额度检查配置" @retry="store.start()"><QuotaCheckSettings v-model="settings.quotaCheck" :next-check-at="s?.nextQuotaCheckAt ?? null" /></DataRegion></section><section class="card settings-card"><DataRegion :loading="store.loading.settings" :error="store.snapshotError" label="监控与桌面配置" @retry="store.start()"><h2>监控与桌面</h2><div class="setting-row"><div><strong>投递队列并发限制</strong><p>仅计算由本助手提交且尚未结束的续跑轮次；暂停或到期不会撤回消息或提前释放槽位。</p></div><el-switch v-model="settings.queue.enabled"/><el-input-number v-model="settings.queue.limit" :min="1" :max="20"/></div><div class="setting-row"><div><strong>任务检查间隔</strong><p>刷新会话列表并检查托管状态；额度查询使用上方独立策略。</p></div><el-input-number v-model="settings.pollSeconds" :min="10" :max="300" :step="5" /><span>秒</span></div><div class="setting-row"><div><strong>桌面通知</strong><p>额度停止、续跑提交、完成或需要处理时通知。</p></div><el-switch v-model="settings.notifications" /></div><div class="setting-row"><div><strong>关闭窗口后保留托盘</strong><p>从托盘选择“退出并停止监控”才会结束进程。</p></div><el-switch v-model="settings.closeToTray" /></div><h2 class="advanced-title">连接参数 <small>通常无需填写</small></h2><el-form label-position="top"><el-form-item label="调用会话 ID"><el-input v-model="settings.callerThreadId" placeholder="留空：从本机 Codex 会话索引自动发现" /></el-form-item><el-form-item label="桌面工具管道"><el-input v-model="settings.pipe" placeholder="留空：自动发现唯一的 Codex 桌面管道" /></el-form-item></el-form><p class="muted">连接依赖当前 Codex 桌面版本的内部工具桥接；升级后若不兼容，应用会停止发送并显示错误。</p><el-button type="primary" :loading="store.isPending('settings')" @click="saveSettings">保存设置</el-button></DataRegion></section><section v-if="store.loading.settings || store.snapshotError" class="card settings-card"><DataRegion :loading="store.loading.settings" :error="store.snapshotError" label="外观设置" @retry="store.start()" /></section><AppearanceSettings v-else /><LocalDataSettings /></template>
      <SoftwareUpdatePage v-if="page === 'updates'" :status="softwareUpdate" :status-error="softwareUpdateError" @retry="loadSoftwareUpdate" />
      <TemplatesPage v-if="page === 'templates'" />
      <ResetCardsPage v-if="page === 'resetCards'" />
      <HistoryPage v-if="page === 'history'" />
      <ManualPage v-if="page === 'guide'" :snapshot="s" />
    </main>

    <el-dialog :model-value="!!selected" title="托管原会话" width="600px" @close="selected = null"><div class="dialog-target"><span class="task-avatar">C</span><div><strong>{{ selected?.title }}</strong><small>{{ selected?.id }}</small></div></div><el-form label-position="top"><el-form-item label="从模板复制（可继续编辑正文）"><DataRegion :loading="library.templates.state.pending" :error="library.templates.state.error" label="可用模板" size="small" @retry="loadTemplates()"><el-select v-model="templateId" clearable @change="useTemplate"><el-option v-for="t in library.rows" :key="t.id" :value="t.id" :label="t.name"/></el-select></DataRegion></el-form-item><el-form-item label="额度恢复后发送的续跑提示词"><el-input v-model="prompt" type="textarea" :rows="5" :maxlength="10000" show-word-limit /></el-form-item><el-form-item label="最多自动续跑次数"><el-input-number v-model="maxResumes" :min="1" :max="20" /><span class="input-help">再次遇到额度错误时继续等待，正常完成后结束。</span></el-form-item></el-form><TaskPolicyFields v-model="newPolicy"/><div class="consent-box"><el-checkbox v-model="consent">{{ newPolicy.mode==='observe'?'确认仅观察该会话；不授予发送权限。':'允许本应用在该会话因真实额度错误停止后自动发送上述提示词。' }}</el-checkbox><p>运行中与普通完成不会触发发送；人工恢复、审批等待或发送不确定时停止托管。</p></div><template #footer><el-button @click="selected = null">取消</el-button><el-button type="primary" :disabled="!consent || !prompt.trim() || library.templates.state.pending" :loading="store.busy" @click="add">确认并开始托管</el-button></template></el-dialog>
    <el-drawer :model-value="!!detail" title="托管详情" size="480px" @close="detailId = null"><template v-if="detail"><h2>{{ detail.title }}</h2><InspectionPanel :task-id="detail.id" /><p><span class="phase" :class="detail.phase">{{ phaseLabel(detail) }}</span></p><dl class="detail-list"><dt>原会话</dt><dd>{{ detail.targetThreadId }}</dd><dt>托管状态</dt><dd>{{ detail.enabled ? '已开启' : '已停止' }}</dd><dt>说明</dt><dd>{{ reason(detail.reason) || '按规则观察中' }}</dd><dt>续跑次数</dt><dd>{{ detail.resumeCount }} / {{ detail.maxResumes }}</dd><dt>创建时间</dt><dd>{{ time(detail.createdAt) }}</dd><dt>最近变化</dt><dd>{{ time(detail.updatedAt) }}</dd><dt v-if="detail.phase === 'waiting_quota'">下次额度检查</dt><dd v-if="detail.phase === 'waiting_quota'">{{ time(detail.nextCheckAt) }}</dd><dt>续跑提示词</dt><dd class="prompt-content">{{ detail.prompt }}</dd><dt>已记录的真实证据</dt><dd>额度错误：{{ detail.evidence.serverLimitObserved ? '是' : '否' }}<br>阻断额度：{{ detail.evidence.serverQuotaBlockedObserved ? '是' : '否' }}<br>恢复快照：{{ detail.evidence.serverRecoveryObserved ? '是' : '否' }}<br>原会话完成回执：{{ detail.evidence.sameThreadReply ? '是' : '否' }}</dd></dl><el-button v-if="detail.slotHeld || ['sending', 'verifying', 'send_uncertain'].includes(detail.phase)" type="primary" :loading="store.busy" @click="store.command({ type: 'reconcile', id: detail.id }).then(() => detailId = null)">只核对回执，不重新发送</el-button><HistoryPage :key="detail.id" :task-id="detail.id" /><p v-if="detail.lastError" class="error-text">{{ detail.lastError }}</p></template></el-drawer>
  </div>
</template>

<style scoped>
.software-update-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border: 1px solid var(--el-color-primary-light-5);
  border-radius: var(--radius);
  background: var(--el-color-primary-light-9);
  font-size: var(--font-body);
}
</style>
