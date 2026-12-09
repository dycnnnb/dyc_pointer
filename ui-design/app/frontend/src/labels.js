export const views = {workspace: "工作区", drafts: "任务草稿", status: "运行状态"};
export const modes = {guide: "指导", assist: "代操作"};
export const examples = [
  ["document", "file-text", "整理文档", "提取重点和待办事项", "整理当前文档，提取关键信息，并将待办事项归纳为三条。"],
  ["sheet", "table", "处理表格", "筛选、汇总和核对数据", "帮我找出表格中的空值和重复项，先列出需要核对的行，不修改源数据。"],
  ["message", "message", "准备消息", "起草一条待确认的回复", "根据我提供的背景起草一条简洁的回复，发送前让我确认。"],
];
export const errors = {
  busy: "后端正在处理另一项任务，请稍后手动重试。",
  timeout: "本次操作超过后端时限，已停止。",
  backend_unavailable: "当前无法连接到 Anywhere 后端。",
  invalid_request: "请求参数无效，请检查输入内容或运行次数。",
  forbidden: "当前来源不允许访问本机接口。",
  aborted: "等待超时；不会自动重试。",
  live_execution_unavailable: "后端未接入真实执行，没有转为模拟。",
  invalid_response: "后端接口返回异常，无法确认本轮结果。",
  verification_mismatch: "浏览器输入与后端核验的文本不一致，本轮未通过。",
};
export const assetNames = {
  gguf_model: "GGUF 主权重", gguf_projector: "视觉投影", best_v6_lora: "best-v6 LoRA", hf_base: "HF 基座",
};
export const stateNames = {pass: "通过", fail: "失败", skipped: "跳过", unknown: "待核对"};
export const nodeNames = {
  observe: "观察", build_context: "上下文", propose: "动作建议", parse: "输出校验",
  map_coordinates: "坐标换算", precheck: "执行前复核", execute_sim: "模拟执行",
  verify_step: "步骤验证", verify_final: "最终验证",
};
const reasons = {
  structure_check_passed: "文件结构通过",
  provider_not_selected: "当前未选择该模型提供方",
  asset_file_missing: "未找到所需文件",
  invalid_gguf_header: "GGUF 文件头无效",
  invalid_safetensors_header: "权重文件头无效",
  asset_not_readable_or_invalid: "文件无法读取或内容无效",
  local_base_path_required: "未配置本地 HF 基座",
  target_text_matches: "已核对目标字段和完整文本",
  target_text_mismatch: "目标文本不一致",
  target_state_unavailable: "缺少验证证据",
};

export const explain = (code) => reasons[code] || code;
export const elapsed = (ms) => Number.isFinite(ms) ? `${ms.toFixed(2)} ms` : "—";
export const errorText = (error) => errors[error.message] || "操作未完成，请刷新运行状态。";
