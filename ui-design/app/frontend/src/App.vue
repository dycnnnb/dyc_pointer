<script setup>
import {computed, nextTick, onBeforeUnmount, onMounted, ref} from "vue";
import RealismButton from "./RealismButton.vue";
import TraceResult from "./TraceResult.vue";
import {assetNames, elapsed, examples, explain, modes, stateNames, views} from "./labels.js";
import {useAnywhere} from "./useAnywhere.js";

const {
  drafts, prompt, mode, editing, notice, canSave, edit, saveDraft, removeDraft,
  backend, refreshing, statusAsked, active, online, canRun, maxRuns, assetResult, assetNote,
  diagnosticResult, diagnosticNote, taskResult, taskNote, suite,
  refresh, checkAssets, diagnose, runTask, checkAll,
} = useAnywhere();

const view = ref("workspace");
const openNav = ref(false);
const provider = ref("gguf");
const runs = ref(1);
const diagnosticOpen = ref(false);
const taskGroup = ref(false);
const textarea = ref(null);
const main = ref(null);
const navClose = ref(null);
const navOpen = ref(null);
const taskMessage = ref(null);
const newDraft = ref(null);
let requestedFocus = "";
const formatter = new Intl.DateTimeFormat("zh-CN", {month: "short", day: "numeric", hour: "2-digit", minute: "2-digit"});

const connectionLabel = computed(() => online.value ? "本机后端已连接" : statusAsked.value ? "后端未连接" : "正在连接");
const capabilityRows = computed(() => [
  ["本机后端", online.value ? (backend.value.busy ? "处理中" : "已连接") : statusAsked.value ? "未连接" : "连接中", online.value],
  ["模型推理", backend.value?.real_inference_available ? "可用" : "未接入", backend.value?.real_inference_available],
  ["桌面执行", backend.value?.desktop_available ? "可用" : "未接入", backend.value?.desktop_available],
  ["模拟诊断", backend.value?.simulation_available ? "可用" : "不可用", backend.value?.simulation_available],
]);
const guardRows = computed(() => [
  ["并发上限", online.value ? "1 项" : "—"],
  ["诊断运行上限", backend.value ? `${maxRuns.value} 次` : "—"],
  ["后端时限", backend.value ? `${backend.value.limits.timeout_seconds} 秒` : "—"],
  ["自动重试", online.value ? "关闭" : "—"],
]);

function syncRoute() {
  const hash = location.hash.slice(1);
  view.value = Object.hasOwn(views, hash) ? hash : "workspace";
  document.title = `Anywhere · ${views[view.value]}`;
  openNav.value = false;
}

function afterEnter() {
  if (requestedFocus === "composer" && textarea.value) {
    textarea.value.focus();
    requestedFocus = "";
  }
  if (requestedFocus === "result" && taskMessage.value) {
    taskMessage.value.focus();
    requestedFocus = "";
  }
}

function navigate(target, focus) {
  requestedFocus = focus;
  if (target === view.value) {
    openNav.value = false;
    nextTick(afterEnter);
    return;
  }
  location.hash = target;
  syncRoute();
}

function openComposer(entry = null) {
  if (edit(entry)) navigate("workspace", "composer");
}

function remove(id) {
  if (removeDraft(id)) nextTick(() => newDraft.value?.focus());
}

function changeNav(open, restore = false) {
  openNav.value = open;
  nextTick(() => {
    if (open) navClose.value?.focus();
    else if (restore) navOpen.value?.focus();
  });
}

function closeOnEscape(event) {
  if (event.key === "Escape" && openNav.value) changeNav(false, true);
}

function submitIntegration() {
  if (!canRun.value || !prompt.value.trim() || !backend.value?.task_integration_available) return;
  taskGroup.value = true;
  diagnosticOpen.value = true;
  navigate("status", "result");
  runTask();
}

function runAll() {
  if (!canRun.value) return;
  taskGroup.value = true;
  diagnosticOpen.value = true;
  checkAll();
}

onMounted(() => {
  syncRoute();
  refresh();
  window.addEventListener("hashchange", syncRoute);
  window.addEventListener("keydown", closeOnEscape);
});
onBeforeUnmount(() => {
  window.removeEventListener("hashchange", syncRoute);
  window.removeEventListener("keydown", closeOnEscape);
});
</script>

<template>
  <a class="skip" href="#main" @click.prevent="main?.focus()">跳到工作区</a>
  <div class="app-shell" :class="{ 'nav-open': openNav }">
    <aside class="rail" id="rail" aria-label="主导航">
      <div class="rail-head">
        <a class="brand" href="#workspace">
          <span class="brand-mark"><i class="icon" data-icon="pointer" aria-hidden="true"></i></span>
          <span>Anywhere</span>
        </a>
        <button ref="navClose" class="icon-button rail-close" aria-label="关闭导航" title="关闭导航" @click="changeNav(false, true)"><i class="icon" data-icon="x"></i></button>
      </div>
      <RealismButton class="new-task" icon="plus" @click="openComposer()">新建任务 <i class="icon end-icon" data-icon="arrow-up-right"></i></RealismButton>
      <nav class="navigation">
        <a v-for="(label, route, index) in views" :key="route" :href="'#' + route" :data-view="route" :aria-current="view === route ? 'page' : undefined">
          <i class="icon" :data-icon="['layout-grid', 'file-text', 'activity'][index]" aria-hidden="true"></i>{{ label }}
          <span v-if="route === 'drafts' && drafts.length" id="draft-count" class="count">{{ drafts.length }}</span>
        </a>
      </nav>
      <div class="rail-footer">
        <a href="#status" class="rail-link">
          <span class="rail-footer-icon"><i class="icon" data-icon="shield-check"></i></span>
          <span><strong>本机保护</strong><small>{{ online ? '单任务 · 无自动重试' : '等待后端' }}</small></span>
          <i class="icon end-icon" data-icon="chevron-right"></i>
        </a>
      </div>
    </aside>
    <button class="scrim" :hidden="!openNav" aria-label="关闭导航" @click="changeNav(false, true)"></button>
    <div class="surface">
      <header class="topbar">
        <div class="bar-label">
          <button ref="navOpen" class="icon-button mobile-menu" aria-label="打开导航" title="打开导航" aria-controls="rail" :aria-expanded="openNav" @click="changeNav(true)"><i class="icon" data-icon="menu-2"></i></button>
          <span id="page-label">{{ views[view] }}</span>
        </div>
        <div class="top-tools">
          <a href="#status" class="connection glass" id="connection" :data-state="online ? 'online' : statusAsked ? 'offline' : 'waiting'"><span class="connection-dot"></span><span id="connection-label">{{ connectionLabel }}</span></a>
          <a href="#status" class="icon-button settings-button" aria-label="运行设置" title="运行设置"><i class="icon" data-icon="settings"></i></a>
        </div>
      </header>
      <main ref="main" id="main" tabindex="-1">
        <Transition name="pane" mode="out-in" @after-enter="afterEnter">
          <section v-if="view === 'workspace'" key="workspace" id="view-workspace" class="view workspace-view" aria-labelledby="workspace-title">
            <div class="work-canvas">
              <div class="art" aria-hidden="true"></div>
              <div class="content workspace-content">
                <div class="intro">
                  <div class="intro-brand"><i class="icon" data-icon="sparkles"></i>Anywhere</div>
                  <h1 id="workspace-title">你想完成什么？</h1>
                </div>
                <form id="composer" class="composer glass" aria-label="任务编辑器" @submit.prevent="saveDraft">
                  <label for="prompt" class="visually-hidden">任务指令</label>
                  <textarea ref="textarea" v-model="prompt" id="prompt" name="prompt" maxlength="2000" rows="3" placeholder="例如，把这周的会议纪要整理成三条待办……" aria-describedby="composer-state"></textarea>
                  <div class="composer-bar">
                    <fieldset class="mode-control">
                      <legend class="visually-hidden">任务模式</legend>
                      <label v-for="(label, value) in modes" :key="value"><input v-model="mode" type="radio" name="mode" :value="value"><span><i class="icon" :data-icon="value === 'guide' ? 'pointer' : 'device-desktop'"></i>{{ label }}</span></label>
                    </fieldset>
                    <RealismButton type="submit" id="save-draft" icon="arrow-up" :disabled="!canSave" primary>{{ editing ? '更新草稿' : '保存草稿' }}</RealismButton>
                  </div>
                </form>
                <div class="composer-status">
                  <p id="composer-state" role="status">模型推理与桌面执行尚未接入。</p>
                  <Transition name="pop">
                    <RealismButton v-if="prompt.trim() && backend?.task_integration_available" type="button" id="run-task" icon="player-play" title="在模拟环境中核对当前指令" :disabled="!canRun" @click="submitIntegration">运行联调</RealismButton>
                  </Transition>
                  <span id="prompt-count" aria-hidden="true">{{ prompt.length }} / 2000</span>
                </div>
                <section class="examples" aria-labelledby="examples-title">
                  <h2 id="examples-title">快速开始</h2>
                  <div class="examples-grid">
                    <button v-for="[kind, icon, title, detail, instruction] in examples" :key="kind" type="button" class="example" @click="openComposer({prompt: instruction})">
                      <span class="example-icon" :class="kind"><i class="icon" :data-icon="icon"></i></span>
                      <span><strong>{{ title }}</strong><small>{{ detail }}</small></span><i class="icon example-arrow" data-icon="arrow-up-right"></i>
                    </button>
                  </div>
                </section>
              </div>
            </div>
          </section>
          <section v-else-if="view === 'drafts'" key="drafts" id="view-drafts" class="view content inner-view" aria-labelledby="drafts-title">
            <div class="view-heading"><h1 id="drafts-title">任务草稿</h1><button ref="newDraft" class="button glass" @click="openComposer()"><i class="icon" data-icon="plus"></i>新建任务</button></div>
            <TransitionGroup name="rows" tag="div" id="draft-items" class="list" aria-live="polite">
              <div v-for="entry in drafts" :key="entry.id" class="list-row">
                <button class="draft-open" @click="openComposer(entry)"><strong>{{ entry.prompt }}</strong><small>{{ modes[entry.mode] }} · {{ formatter.format(entry.updated) }}</small></button>
                <button class="icon-button" aria-label="删除草稿" title="删除草稿" @click="remove(entry.id)"><i class="icon" data-icon="trash"></i></button>
              </div>
            </TransitionGroup>
            <div v-if="!drafts.length" id="draft-empty" class="empty"><i class="icon" data-icon="file-text"></i><h2>还没有草稿</h2><p>保存后的任务将显示在这里。</p></div>
          </section>
          <section v-else key="status" id="view-status" class="view content inner-view" aria-labelledby="status-title">
            <div class="view-heading">
              <h1 id="status-title">运行状态</h1>
              <div class="status-actions">
                <button class="icon-button" aria-label="刷新状态" title="刷新状态" :disabled="refreshing || Boolean(active)" @click="refresh"><i class="icon" data-icon="refresh"></i></button>
                <RealismButton id="check-all" icon="activity" :busy="active === 'all'" :disabled="!canRun" primary @click="runAll">{{ active === 'all' ? '联调中…' : '全部联调' }}</RealismButton>
              </div>
            </div>
            <dl id="capabilities" class="capabilities"><div v-for="[label, value, available] in capabilityRows" :key="label"><dt>{{ label }}</dt><dd :data-flag="available ? 'pass' : undefined">{{ value }}</dd></div></dl>
            <section v-if="suite.length || active === 'all'" class="status-section" aria-label="全量联调">
              <h2><i class="icon" data-icon="activity"></i>全量联调</h2>
              <TransitionGroup name="rows" tag="ul" class="list" id="suite-results" aria-live="polite">
                <li v-for="row in suite" :key="row.title" class="list-row"><div><strong>{{ row.title }}</strong><small>{{ row.note }}</small></div><p :data-flag="row.status">{{ stateNames[row.status] }}</p></li>
              </TransitionGroup>
            </section>
            <section class="status-section" aria-labelledby="guard-title">
              <h2 id="guard-title"><i class="icon" data-icon="shield-check"></i>循环保护</h2>
              <dl id="limits" class="limits"><div v-for="[label, value] in guardRows" :key="label"><dt>{{ label }}</dt><dd>{{ value }}</dd></div></dl>
            </section>
            <section class="status-section" aria-labelledby="assets-title">
              <div class="section-head">
                <h2 id="assets-title">模型资产</h2>
                <div class="status-actions">
                  <select v-model="provider" class="provider-select" aria-label="资产检查类型" :disabled="Boolean(active)"><option value="gguf">GGUF</option><option value="hf-lora">HF + LoRA</option></select>
                  <RealismButton id="check-assets" icon="stack-2" :busy="active === 'assets'" :disabled="!canRun" @click="checkAssets(provider)">检查文件</RealismButton>
                </div>
              </div>
              <p class="muted" id="asset-note" aria-live="polite">{{ assetNote }}</p>
              <ul class="list" id="asset-list">
                <li v-for="entry in assetResult?.checks" :key="entry.name" class="list-row">
                  <div><strong>{{ assetNames[entry.name] || entry.name }}</strong><small>{{ explain(entry.reason) }}</small></div>
                  <p :data-flag="entry.status">{{ stateNames[entry.status] }} · {{ elapsed(entry.duration_ms) }}</p>
                </li>
              </ul>
            </section>
            <details class="diagnostics" id="diagnostics" :open="diagnosticOpen" @toggle="diagnosticOpen = $event.target.open">
              <summary><span><i class="icon" data-icon="activity"></i>模拟诊断</span><i class="icon" data-icon="chevron-down"></i></summary>
              <div class="diagnostics-body">
                <div v-if="taskGroup" id="task-result-group">
                  <p ref="taskMessage" class="muted" id="task-result" aria-live="polite" tabindex="-1">{{ taskNote }}</p>
                  <ul class="list" id="task-log"><TraceResult v-if="taskResult" :title="'当前指令 · ' + modes[taskResult.mode]" :entry="taskResult" /></ul>
                </div>
                <p class="muted">固定样例 · 不加载模型</p>
                <form id="diagnostic-form" class="diagnostic-form" @submit.prevent="diagnose(runs)">
                  <label for="repeat">次数</label><input v-model.number="runs" type="number" id="repeat" min="1" :max="maxRuns" required :disabled="Boolean(active)">
                  <RealismButton type="submit" id="run-diagnostic" icon="player-play" :busy="active === 'diagnostic'" :disabled="!canRun || !backend?.simulation_available">运行诊断</RealismButton>
                </form>
                <p class="muted" id="diagnostic-result" aria-live="polite">{{ diagnosticNote }}</p>
                <ul class="list" id="diagnostic-list"><TraceResult v-for="(entry, index) in diagnosticResult?.results" :key="index" :title="'模拟任务 ' + (index + 1)" :entry="entry" /></ul>
              </div>
            </details>
          </section>
        </Transition>
      </main>
      <footer class="environment"><span><span class="mini-dot"></span>Anywhere 工作区</span><a href="#status"><i class="icon" data-icon="shield-check"></i> 本机保护</a></footer>
    </div>
  </div>
  <Transition name="pop"><div v-if="notice" id="notification" class="notification glass" role="status">{{ notice }}</div></Transition>
</template>
