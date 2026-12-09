import {computed, ref} from "/vue/runtime.js";
import {anywhereApi, verifyTaskResult} from "/api.js";
import {elapsed, errorText, modes} from "./labels.js";

const key = "anywhere:drafts:v1";
const maxDrafts = 40;
const maxText = 2000;
const suiteText = "Anywhere 联调\n核对字符、坐标和最终状态：🧪";
const metrics = (data) => `模拟通过 ${data.passed}/${data.runs} · 端到端 P95 ${elapsed(data.elapsed_ms.p95)}`;

function loadDrafts() {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((draft) => draft && typeof draft.id === "string" &&
      typeof draft.prompt === "string" && draft.prompt.length <= maxText &&
      Object.hasOwn(modes, draft.mode) && Number.isFinite(draft.updated) &&
      Number.isFinite(new Date(draft.updated).valueOf())).slice(0, maxDrafts);
  } catch {
    return [];
  }
}

export function useAnywhere() {
  const drafts = ref(loadDrafts());
  const prompt = ref("");
  const mode = ref("guide");
  const editing = ref(null);
  const notice = ref("");
  let dismiss = 0;

  const original = computed(() => drafts.value.find((entry) => entry.id === editing.value));
  const canSave = computed(() => Boolean(prompt.value.trim()) &&
    (original.value?.prompt !== prompt.value.trim() || original.value?.mode !== mode.value));

  function notify(text) {
    clearTimeout(dismiss);
    notice.value = text;
    dismiss = setTimeout(() => { notice.value = ""; }, 3400);
  }

  function persist(next) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      drafts.value = next;
      return true;
    } catch {
      notify("无法写入本地存储，当前文本未清除。");
      return false;
    }
  }

  function edit(entry) {
    if (canSave.value && !window.confirm("当前任务有未保存的修改。要放弃修改吗？")) return false;
    editing.value = entry?.id ?? null;
    prompt.value = entry?.prompt ?? "";
    mode.value = entry?.mode ?? "guide";
    return true;
  }

  function saveDraft() {
    if (!canSave.value) return;
    if (!editing.value && drafts.value.length >= maxDrafts) {
      notify("草稿已达 40 条，请先删除不再使用的任务。");
      return;
    }
    const updating = Boolean(editing.value);
    const entry = {
      id: editing.value || crypto.randomUUID(), prompt: prompt.value.trim(), mode: mode.value, updated: Date.now(),
    };
    if (persist([entry, ...drafts.value.filter((draft) => draft.id !== entry.id)])) {
      editing.value = entry.id;
      notify(updating ? "草稿已更新" : "任务已保存到本机浏览器");
    }
  }

  function removeDraft(id) {
    if (!window.confirm("确定删除这条草稿？")) return false;
    if (!persist(drafts.value.filter((entry) => entry.id !== id))) return false;
    if (editing.value === id) {
      prompt.value = "";
      editing.value = null;
      mode.value = "guide";
    }
    notify("草稿已删除");
    return true;
  }

  const backend = ref(null);
  const refreshing = ref(false);
  const statusAsked = ref(false);
  const active = ref("");
  const online = computed(() => backend.value?.backend_available === true);
  const canRun = computed(() => online.value && !active.value && !backend.value?.busy);
  const maxRuns = computed(() => backend.value?.limits?.max_demo_runs ?? 1);
  const maxTimeout = () => ((backend.value?.limits?.timeout_seconds ?? 15) + 5) * 1000;
  const assetResult = ref(null);
  const assetNote = ref("尚未检查");
  const diagnosticResult = ref(null);
  const diagnosticNote = ref("");
  const taskResult = ref(null);
  const taskNote = ref("");
  const suite = ref([]);

  async function refresh() {
    if (refreshing.value) return;
    refreshing.value = true;
    try {
      const data = await anywhereApi.capabilities();
      backend.value = data?.api_version === 1 ? data : null;
    } catch {
      backend.value = null;
    } finally {
      statusAsked.value = true;
      refreshing.value = false;
    }
  }

  async function withJob(kind, message, execute) {
    if (!canRun.value) return;
    active.value = kind;
    if (message) message.value = "正在运行…";
    try {
      await execute();
    } catch (error) {
      if (message) message.value = errorText(error);
      else notify(errorText(error));
    } finally {
      await refresh();
      active.value = "";
    }
  }

  async function requestAssets(provider, timeout = maxTimeout()) {
    const data = await anywhereApi.checkAssets(provider, timeout);
    assetResult.value = data;
    assetNote.value = data.passed ? "文件结构检查通过，未验证推理。" : "必需模型文件未通过检查。";
    return data;
  }

  function checkAssets(provider) {
    return withJob("assets", assetNote, () => requestAssets(provider));
  }

  async function requestDiagnostic(runs, timeout = maxTimeout()) {
    const data = await anywhereApi.diagnostics(runs, timeout);
    diagnosticResult.value = data;
    diagnosticNote.value = metrics(data);
    return data;
  }

  function diagnose(runs) {
    if (!Number.isInteger(runs) || runs < 1 || runs > maxRuns.value) return;
    return withJob("diagnostic", diagnosticNote, () => requestDiagnostic(runs));
  }

  async function requestTask(instruction, requestMode, timeout = maxTimeout()) {
    const payload = {instruction, mode: requestMode, execution: "simulation"};
    const data = await verifyTaskResult(await anywhereApi.submitTask(payload, timeout), payload);
    taskResult.value = data;
    taskNote.value = data.status === "pass" ?
      "联调通过：输入文本与后端结果一致。仅模拟，未操作桌面。" : "联调未通过。仅模拟，未操作桌面。";
    return data;
  }

  function runTask() {
    if (!prompt.value.trim() || !canRun.value || !backend.value?.task_integration_available) return;
    taskResult.value = null;
    return withJob("task", taskNote, () => requestTask(prompt.value, mode.value));
  }

  function checkAll() {
    return withJob("all", null, async () => {
      const start = performance.now();
      suite.value = [];
      const checks = [
        ["GGUF 资产", (timeout) => requestAssets("gguf", timeout).then(data => ({
          status: data.passed ? "pass" : "fail", note: "主权重、视觉投影和 LoRA 文件状态",
        }))],
        ["HF + LoRA", (timeout) => anywhereApi.checkAssets("hf-lora", timeout).then(data => {
          const failed = data.checks.filter(check => check.required && check.status !== "pass");
          const missing = failed.length === 1 && failed[0].reason === "local_base_path_required";
          return {
            status: missing ? "skipped" : data.passed ? "pass" : "fail",
            note: missing ? "未配置本地 HF 基座" : data.passed ? "基座与适配器结构通过" : "检查基座与适配器配置",
          };
        })],
        ["任务联调", (timeout) => requestTask(suiteText, "guide", timeout).then(data => ({
          status: data.status, note: "核对文本、坐标和最终状态",
        }))],
        ["固定诊断", (timeout) => requestDiagnostic(1, timeout).then(data => ({
          status: data.failed === 0 ? "pass" : "fail", note: metrics(data),
        }))],
      ];
      for (const [title, execute] of checks) {
        const remaining = 45000 - (performance.now() - start);
        if (remaining <= 0) {
          suite.value.push({title, status: "skipped", note: "全量联调已到达总时限"});
          continue;
        }
        try {
          suite.value.push({title, ...await execute(Math.min(remaining, maxTimeout()))});
        } catch (error) {
          suite.value.push({title, status: "fail", note: errorText(error)});
        }
      }
      const liveAvailable = backend.value?.real_inference_available && backend.value?.desktop_available;
      suite.value.push({
        title: "真实推理 / 桌面执行", status: "skipped",
        note: liveAvailable ? "全量联调不触发真实执行" : "当前后端未提供执行能力",
      });
    });
  }

  return {
    drafts, prompt, mode, editing, notice, canSave, edit, saveDraft, removeDraft,
    backend, refreshing, statusAsked, active, online, canRun, maxRuns, assetResult, assetNote,
    diagnosticResult, diagnosticNote, taskResult, taskNote, suite,
    refresh, checkAssets, diagnose, runTask, checkAll,
  };
}
