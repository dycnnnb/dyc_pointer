"use strict";

const byId = (id) => document.getElementById(id);
const form = byId("composer");
const glass = document.querySelector(".glass");
const prompt = byId("prompt");
const timeline = byId("timeline");
const messages = byId("messages");
const connection = byId("connection");
const model = byId("model");
const device = byId("device");
const attach = byId("attach");
const code = byId("code");
const desktopMode = byId("desktop-mode");
const mic = byId("mic");
const send = byId("send");
const stop = byId("stop");
const closeWindow = byId("close-window");
const backendError = byId("backend-error");
const working = byId("working");
const stages = [...working.querySelectorAll(".plan-item")];
const stageLabels = {preflight: "正在检查运行环境", model_load: "正在加载本地模型", generate: "正在生成回复", cancelling: "正在停止"};
const runLabels = ["正在打开 Windows 搜索", "正在输入应用名", "best-v6 正在定位真实搜索结果", "正在核验目标窗口",
  "正在准备 Edge 搜索标签页", "正在输入并提交搜索词", "正在核验搜索结果页"];
const stepLabels = {pending: "待执行", running: "执行中", done: "已验证", failed: "未通过", unknown: "未确认", stopped: "已停止"};
const readyLabel = "本地后端已连接";

const errors = {
  invalid_prompt: "消息超出本地模型的输入限制或包含无效字符。",
  inference_busy: "另一个 Anywhere 窗口正在使用模型。请结束该任务或释放模型。",
  inference_cancelled: "已停止生成。",
  converted_adapter_missing: "未找到 best-v6 适配器。请检查模型文件，或在设置中选择基础模型。",
  llama_runtime_missing: "找不到本地推理程序。请确认 EXE 位于项目根目录。",
  gpu_runtime_missing: "找不到 GPU 推理程序。可在设置中选择 CPU。",
  gpu_probe_failed: "无法检查 GPU 显存。可在设置中选择 CPU。",
  gpu_not_detected: "未检测到受支持的 NVIDIA GPU。可在设置中选择 CPU。",
  gpu_offload_not_verified: "无法确认模型已加载到 GPU。可在设置中选择 CPU。",
  insufficient_vram: "可用显存不足 3200 MiB。请释放显存，或在设置中选择 CPU。",
  insufficient_ram: "可用内存不足 10 GiB。请关闭占用内存的程序后重试。",
  memory_status_unavailable: "无法读取系统可用内存。",
  warm_memory_pressure: "剩余内存或显存不足，已释放模型。",
  model_asset_unavailable: "本地模型文件缺失或无法读取。请确认项目目录完整。",
  invalid_gguf_asset: "本地模型不是有效的 GGUF 文件。",
  adapter_not_active: "运行时未能确认 best-v6 适配器生效。",
  adapter_mode_not_verified: "未能核验本地模型的适配器状态。",
  invalid_image: "无法读取图片。请选择 PNG、JPEG 或 WebP 文件。",
  image_file_too_large: "图片超过 12 MiB，请换一张更小的图片。",
  image_resolution_too_large: "图片分辨率太高，请缩小后重试。",
  pillow_required_for_images: "无法处理图片，仍可发送文字。",
  model_load_timeout: "加载超时，已释放模型。",
  inference_timeout: "生成超时，已释放模型。",
  model_process_exited: "本地推理进程提前退出。",
  model_request_failed: "本地模型未能处理这条请求。",
  empty_model_response: "本地模型没有返回内容。",
  task_invalid_instruction: "请填写一条简短的打开指令。",
  task_unsupported: "目前支持打开一个已安装应用，或打开 Edge 并搜索指定关键词。",
  task_plan_invalid: "Qwen 没有生成完整的可执行计划，未调用鼠标。",
  edge_search_invalid_term: "请提供一条纯文本搜索词，不要附加网址或其他任务。",
  edge_window_changed: "Edge 窗口已变化，已停止。",
  edge_tab_not_ready: "Edge 已打开，但未能核验新的标签页，未搜索。",
  edge_tab_changed: "Edge 的当前标签页已变化，已停止。",
  edge_search_field_not_ready: "Edge 已打开，但未能确认地址栏处于搜索模式，未输入。",
  edge_search_text_not_verified: "Edge 地址栏中的搜索词未通过核验，未提交。",
  edge_search_results_not_verified: "已在 Edge 提交搜索词，但未核验到结果页，不会重复提交。",
  task_plan_unbound: "计划里的目标与指令不一致，未调用鼠标。",
  task_no_plan: "没有可执行的计划，请重新发送指令。",
  task_plan_expired: "计划已过期，请重新发送指令。",
  task_foreground_required: "未能读取当前前台窗口，已停止。",
  search_start_from_anywhere: "开始时请保持 Anywhere 在前台。",
  search_window_not_ready: "没有核验到 Windows 搜索输入框，未输入。",
  search_field_not_empty: "搜索框非空或失去焦点，未输入。",
  search_query_not_verified: "未能核对系统搜索框中的应用名。",
  search_keyboard_rejected: "Windows 未完整接收搜索输入，已停止。",
  search_input_held: "检测到按键或鼠标按钮仍被按住，已停止。",
  search_ocr_unavailable: "Windows 本地文字识别不可用，未点击。",
  search_no_unique_app: "真实搜索结果中没有核验到唯一的同名应用，未点击。",
  search_model_point_outside: "best-v6 坐标不在已核验的真实应用结果内，未点击。",
  search_result_covered: "真实搜索结果被遮挡，未点击。",
  search_cursor_other_monitor: "鼠标与目标在不同屏幕，已停止。",
  search_app_not_verified: "已点击搜索结果，但未核验到目标应用窗口。未重试。",
  task_cursor_outside: "鼠标不在目标窗口内，或鼠标按钮仍被按住。",
  task_window_changed: "前台窗口或窗口尺寸已变化，已停止。",
  task_window_covered: "目标窗口被遮挡或超出屏幕，未点击。",
  task_window_too_large: "目标窗口太大，请缩小后重试。",
  task_target_covered: "定位点不可见，未点击。",
  task_accessibility_unavailable: "无法读取目标控件的 Windows 无障碍信息，未点击。",
  task_screen_changed: "定位后目标画面发生变化，未点击。",
  task_capture_failed: "无法抓取目标窗口，未点击。",
  task_failed: "未能完成本次桌面操作。",
  cursor_user_interrupted: "检测到鼠标移动，已停止自动操作。",
  cursor_focus_changed: "目标窗口失去前台焦点，已停止。",
  cursor_distance_limit: "鼠标离目标太远，已停止。",
  cursor_button_held: "检测到鼠标按钮被按住，已停止。",
  adapter_not_verified: "未能确认 best-v6 适配器生效，未点击。",
  unexpected_native_click_format: "best-v6 返回的文本不符合坐标格式，未点击。",
  search_model_target_not_found: "best-v6 未能在搜索截图中确认应用，未点击。",
  coordinate_out_of_range: "best-v6 返回的坐标超出窗口，未点击。",
  click_input_rejected: "Windows 拒绝了鼠标输入。",
  click_partial_input: "Windows 只接收了部分输入，结果未验证，不会重试。",
};

const encoder = new TextEncoder();
let api;
let limits;
let modelReady = false;
let checkingModel = false;
let modelCheck = 0;
let request = 0;
let busy = false;
let picking = false;
let image = "";
let recognition;
let checkingSpeech = false;
let pendingTask;

glass.addEventListener("pointerdown", (event) => {
  const handle = event.target.closest("[data-window-drag], [data-resize]");
  if (!api || !handle || event.button !== 0 || event.pointerType !== "mouse") return;
  event.preventDefault();
  const end = () => document.documentElement.classList.remove("window-dragging");
  handle.setPointerCapture(event.pointerId);
  handle.addEventListener("lostpointercapture", end, {once: true});
  document.documentElement.classList.add("window-dragging");
  api.begin_window_drag(handle.dataset.windowDrag || handle.dataset.resize).catch(end);
});

const notify = (text) => { connection.textContent = text; };
const codeMode = () => code.getAttribute("aria-pressed") === "true";
const desktop = () => desktopMode.getAttribute("aria-pressed") === "true";
const tooLong = () => limits && encoder.encode(prompt.value.trim()).length +
  (!desktop() && codeMode() ? limits.codePrefixBytes : 0) > limits.maxPromptBytes;

function sync() {
  const locked = busy || picking;
  send.disabled = !modelReady || locked || checkingSpeech || !!recognition || !prompt.value.trim() || tooLong();
  send.hidden = busy;
  stop.hidden = !busy;
  desktopMode.disabled = !api || locked || checkingSpeech || !!recognition;
  attach.disabled = !api || locked || desktop();
  byId("remove").disabled = locked;
  byId("release").disabled = !api || locked;
  byId("check-model").disabled = !api || locked || checkingModel;
  byId("new-chat").disabled = !api || locked;
  model.disabled = !api || locked || desktop();
  device.disabled = !api || locked;
  code.disabled = locked || desktop();
  mic.disabled = !api || locked;
  closeWindow.disabled = !api;
  byId("attachment").hidden = !image || desktop();
  byId("attachment-label").textContent = image;
  byId("attachment-label").title = image;
  byId("pointer-mode").textContent = desktop() ? "AI Pointer · 已开启" : "AI Pointer · 已关闭";
  prompt.placeholder = desktop() ? "要打开什么？" : "想问点什么？";
}

function showMessage(kind, text, detail) {
  const item = document.createElement("article");
  item.className = `message ${kind}`;
  const reply = item.classList.contains("assistant");
  if (reply) {
    const pointer = document.createElement("img");
    pointer.className = "reply-pointer";
    pointer.src = "assets/figma-pointer.svg";
    pointer.alt = "";
    item.append(pointer);
  }
  const copy = document.createElement("p");
  copy.textContent = text;
  item.append(copy);
  if (detail) {
    const caption = document.createElement("small");
    caption.textContent = detail;
    item.append(caption);
  }
  if (reply && !item.classList.contains("error")) {
    const check = document.createElement("span");
    check.className = "reply-check";
    check.setAttribute("aria-hidden", "true");
    item.append(check);
  }
  messages.append(item);
  timeline.scrollTop = timeline.scrollHeight;
  return item;
}

function failure(error) {
  return errors[error] || "本地后端未能完成请求，请重试。";
}

function setModelState(text, error = "") {
  notify(text);
  backendError.textContent = error;
  byId("backend-notice").hidden = !error;
}

async function checkModel() {
  if (!api || busy) return;
  const check = ++modelCheck;
  modelReady = false;
  checkingModel = true;
  setModelState("正在检查本地模型");
  sync();
  let ready = false;
  let error;
  try {
    const result = await (desktop() ? api.check_task_models(device.value) : api.check_model(model.value, device.value));
    ready = result.ok === true;
    if (!ready) error = failure(result.error);
  } catch {
    error = "无法联系本地后端。请重新打开 Anywhere。";
  }
  if (check !== modelCheck) return;
  modelReady = ready;
  checkingModel = false;
  setModelState(modelReady ? readyLabel : "本地后端不可用", error);
  sync();
}

async function connect() {
  if (api || !window.pywebview?.api) return;
  try {
    const bridge = window.pywebview.api;
    limits = await bridge.configuration();
    model.value = limits.model;
    device.value = limits.device;
    document.documentElement.classList.toggle("clear-glass", limits.glassMode !== "opaque");
    api = bridge;
    await checkModel();
    if (document.activeElement === document.body) prompt.focus();
  } catch {
    setModelState("本地后端不可用", "无法连接本地后端，请重新打开 Anywhere。");
  }
  sync();
}

window.addEventListener("pywebviewready", connect, {once: true});
connect();
sync();

closeWindow.addEventListener("click", () => api.close());
byId("dismiss-notice").addEventListener("click", () => {
  byId("backend-notice").hidden = true;
  prompt.focus();
});

function clearPendingTask() {
  if (!pendingTask) return;
  const {id, actions} = pendingTask;
  pendingTask = null;
  actions.remove();
  api.discard_plan(id).catch(() => {});
}

desktopMode.addEventListener("click", () => {
  clearPendingTask();
  desktopMode.setAttribute("aria-pressed", String(!desktop()));
  checkModel();
  prompt.focus();
});

function updatePrompt() {
  if (!busy && modelReady) notify(tooLong() ? `消息超过 ${limits.maxPromptBytes} UTF-8 字节` : readyLabel);
  sync();
}

prompt.addEventListener("input", updatePrompt);
code.addEventListener("click", () => {
  code.setAttribute("aria-pressed", String(!codeMode()));
  updatePrompt();
  prompt.focus();
});

prompt.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
    event.preventDefault();
    if (!send.disabled) form.requestSubmit(send);
  }
});

function showPhase(phase) {
  if (!stageLabels[phase]) return;
  notify(stageLabels[phase]);
  if (phase === "cancelling") return;
  const current = ["preflight", "model_load", "generate"].indexOf(phase);
  stages.forEach((stage, index) => {
    stage.dataset.state = index < current ? "done" : "";
    if (index === current) stage.setAttribute("aria-current", "step");
    else stage.removeAttribute("aria-current");
  });
}

function showTaskSteps(rows, states) {
  if (!states || states.length !== rows.length) return;
  const previous = rows.findIndex((row) => row.hasAttribute("aria-current"));
  rows.forEach((row, index) => {
    const state = states[index];
    row.dataset.state = state;
    row.cells[2].textContent = stepLabels[state] || stepLabels.pending;
    if (state === "running") row.setAttribute("aria-current", "step");
    else row.removeAttribute("aria-current");
  });
  const current = states.indexOf("running");
  if (current >= 0 && current !== previous) rows[current].scrollIntoView({block: "nearest"});
}

function renderTask(plan) {
  const card = document.createElement("article");
  card.className = "plan task-plan";
  const heading = document.createElement("h1");
  heading.textContent = "Qwen 操作计划";
  const target = document.createElement("small");
  target.textContent = `目标：${plan.target}`;
  const query = document.createElement("small");
  if (plan.search) query.textContent = `搜索：${plan.search}`;
  const table = document.createElement("table");
  table.className = "execution-table";
  table.setAttribute("aria-label", "实际执行步骤");
  const header = table.createTHead().insertRow();
  for (const text of ["#", "步骤", "状态"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = text;
    header.append(th);
  }
  const body = table.createTBody();
  const rows = plan.steps.map((description, index) => {
    const row = body.insertRow();
    const step = document.createElement("span");
    step.className = "plan-check";
    step.textContent = String(index + 1);
    row.insertCell().append(step);
    row.insertCell().textContent = description;
    row.insertCell().textContent = stepLabels.pending;
    return row;
  });
  const actions = document.createElement("div");
  actions.className = "task-actions";
  const confirm = document.createElement("button");
  confirm.type = "button";
  confirm.className = "confirm-task";
  confirm.textContent = "开始实机执行";
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "取消计划";
  confirm.addEventListener("click", () => executeTask(plan, rows));
  cancel.addEventListener("click", () => { clearPendingTask(); notify("已取消计划"); });
  actions.append(confirm, cancel);
  card.append(heading, target);
  if (plan.search) card.append(query);
  card.append(table, actions);
  messages.append(card);
  pendingTask = {id: plan.id, actions};
  timeline.scrollTop = timeline.scrollHeight;
}

async function executeTask(plan, rows) {
  if (busy || pendingTask?.id !== plan.id) return;
  pendingTask.actions.remove();
  pendingTask = null;
  busy = true;
  stop.disabled = false;
  notify(runLabels[0]);
  sync();
  const id = ++request;
  const timer = setInterval(async () => {
    try {
      const states = await api.task_progress();
      if (!busy || id !== request) return;
      showTaskSteps(rows, states);
      const index = states.indexOf("running");
      if (index >= 0 && !stop.disabled) notify(runLabels[index]);
    } catch { /* Terminal response remains authoritative. */ }
  }, 250);
  try {
    const result = await api.execute_task(plan.id);
    showTaskSteps(rows, result.states);
    const summary = result.searched ? `已在 Edge 的新标签页搜索「${plan.search}」。` : `已核验 ${result.opened} 窗口。`;
    showMessage(result.opened ? "assistant" : "assistant error",
                result.opened ? summary : failure(result.error),
                result.log ? `日志：${result.log}` : "Anywhere");
  } catch {
    showMessage("assistant error", failure("task_failed"), "Anywhere");
  } finally {
    clearInterval(timer);
    busy = false;
    updatePrompt();
  }
}

async function submitTask() {
  clearPendingTask();
  const instruction = prompt.value.trim();
  prompt.value = "";
  busy = true;
  stop.disabled = false;
  showMessage("user", instruction, "桌面操作");
  notify("Qwen 正在分析");
  sync();
  try {
    const plan = await api.plan_task(instruction, device.value);
    if (plan.error) {
      showMessage("assistant error", failure(plan.error), plan.log ? `日志：${plan.log}` : "Qwen");
      if (!prompt.value.trim()) prompt.value = instruction;
    } else {
      renderTask(plan);
    }
  } catch {
    showMessage("assistant error", failure("task_failed"), "Qwen");
  } finally {
    busy = false;
    updatePrompt();
    if (pendingTask) notify("等待确认");
  }
}

async function watchProgress(id) {
  if (!busy || id !== request) return;
  try {
    const phase = await api.progress();
    if (busy && id === request) showPhase(phase);
  } catch {
    // Sending and its terminal response do not depend on the progress display.
  }
  if (busy && id === request) setTimeout(() => watchProgress(id), 350);
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (send.disabled) return;
  if (desktop()) return submitTask();
  const instruction = prompt.value.trim();
  const attachment = image;
  prompt.value = "";
  busy = true;
  stop.disabled = false;
  const userMessage = showMessage("user", instruction, attachment);
  working.hidden = false;
  showPhase("preflight");
  timeline.scrollTop = timeline.scrollHeight;
  sync();
  const id = ++request;
  setTimeout(() => watchProgress(id), 350);
  try {
    const result = await api.send(instruction, model.value, device.value, codeMode());
    working.hidden = true;
    if (result.error) {
      userMessage.remove();
      showMessage("assistant error", failure(result.error), result.log ? `日志：${result.log}` : "Anywhere");
      if (!prompt.value.trim()) prompt.value = instruction;
    } else {
      image = "";
      showMessage("assistant", result.text, `Anywhere / ${result.device} / ${result.seconds.toFixed(1)} s`);
    }
  } catch {
    working.hidden = true;
    userMessage.remove();
    showMessage("assistant error", failure(), "Anywhere");
    if (!prompt.value.trim()) prompt.value = instruction;
  } finally {
    busy = false;
    updatePrompt();
    if (document.activeElement === document.body) prompt.focus();
  }
});

stop.addEventListener("click", async () => {
  stop.disabled = true;
  try {
    if ((await api.stop()).stopped && busy) notify(stageLabels.cancelling);
    else if (busy) stop.disabled = false;
  } catch {
    if (busy) stop.disabled = false;
  }
});

attach.addEventListener("click", async () => {
  picking = true;
  sync();
  try {
    const result = await api.pick_image();
    if (result.error) notify(failure(result.error));
    else if (result.name) image = result.name;
  } catch {
    notify("无法打开图片选择器。");
  } finally {
    picking = false;
    sync();
    prompt.focus();
  }
});

async function clearImage() {
  try {
    const result = await api.clear_image();
    if (result.error) {
      notify(failure(result.error));
      return false;
    }
    image = "";
    sync();
    return true;
  } catch {
    notify(failure());
    return false;
  }
}

byId("remove").addEventListener("click", async () => { if (await clearImage()) prompt.focus(); });

async function releaseModel() {
  try {
    const result = await api.release();
    notify(result.error ? failure(result.error) : "已请求释放模型");
  } catch {
    notify(failure());
  }
}

model.addEventListener("change", checkModel);
device.addEventListener("change", () => { clearPendingTask(); checkModel(); });
byId("check-model").addEventListener("click", checkModel);
byId("release").addEventListener("click", releaseModel);
byId("new-chat").addEventListener("click", async () => {
  try {
    const result = await api.new_chat();
    if (result.error) {
      notify(failure(result.error));
      return;
    }
  } catch {
    notify(failure());
    return;
  }
  image = "";
  pendingTask = null;
  messages.replaceChildren();
  prompt.value = "";
  byId("settings").open = false;
  updatePrompt();
  prompt.focus();
});

mic.addEventListener("click", async () => {
  if (recognition) {
    recognition.stop();
    return;
  }
  if (checkingSpeech) return;
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  const unavailable = "当前 WebView 无法使用本地语音输入。";
  if (!Speech?.available || !("processLocally" in Speech.prototype)) {
    notify(unavailable);
    return;
  }
  checkingSpeech = true;
  sync();
  try {
    const lang = navigator.language;
    if (await Speech.available({langs: [lang], processLocally: true}) !== "available") {
      notify(unavailable);
      return;
    }
    recognition = new Speech();
    recognition.lang = lang;
    recognition.processLocally = true;
    recognition.onresult = (event) => {
      prompt.value += (prompt.value ? " " : "") + event.results[0][0].transcript;
      updatePrompt();
      prompt.focus();
    };
    recognition.onerror = () => notify("无法开始本地语音输入。");
    recognition.onend = () => {
      mic.setAttribute("aria-pressed", "false");
      recognition = undefined;
      if (connection.textContent === "正在本地听写") notify(readyLabel);
      sync();
    };
    recognition.start();
    mic.setAttribute("aria-pressed", "true");
    notify("正在本地听写");
  } catch {
    recognition = undefined;
    notify(unavailable);
  } finally {
    checkingSpeech = false;
    sync();
  }
});

for (const type of ["dragover", "drop"]) document.addEventListener(type, (event) => event.preventDefault());
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && byId("settings").open) {
    byId("settings").open = false;
    byId("settings").querySelector("summary").focus();
  }
});
