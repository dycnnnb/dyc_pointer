"""Native Windows front end and a CLI smoke entry for the same model runner."""

import argparse
from concurrent.futures import CancelledError
from dataclasses import asdict
import json
from pathlib import Path
from queue import Empty, Queue
import sys

from .contracts import Rejected, Status
from .desktop_lab import LabResult, run_lab
from .model.desktop_runtime import (
    ADAPTER, InferenceError, InferenceJob, MAX_PROMPT_BYTES, RUNTIME, find_runtime, resolve_model,
)
from .model.desktop_service import DesktopInferenceService


PROFILES = {"best-v6": "best-v6 微调", "base": "Qwen3-VL 基线"}
ACCELERATORS = {"gpu": "NVIDIA GPU", "cpu": "CPU"}
ERRORS = {
    "converted_adapter_missing": "未找到已转换的 best-v6 GGUF 适配器。本次未改用基线。",
    "llama_runtime_missing": "未找到 llama-server.exe。请检查本地推理运行器。",
    "gpu_runtime_missing": "未安装本地 Vulkan GPU 运行器，可手动选择 CPU。",
    "gpu_probe_failed": "无法读取运行器或显存状态。本次未启动模型，可手动选择 CPU。",
    "gpu_not_detected": "没有找到可同时核对设备与显存的 NVIDIA GPU，可手动选择 CPU。",
    "insufficient_vram": "可用显存低于 3200 MiB，未启动 GPU 推理。请关闭占用显存的程序或手动选择 CPU。",
    "gpu_offload_not_verified": "无法确认模型层已载入 GPU。本次已停止，未自动切换 CPU。",
    "model_asset_unavailable": "本地模型文件不完整或不可访问。",
    "invalid_gguf_asset": "模型文件的 GGUF 格式检查失败。",
    "inference_busy": "另一个 Anywhere 窗口在推理或保留模型，请先释放模型后再试。",
    "insufficient_ram": "可用内存不足 10 GiB，未启动模型。请关闭占内存的程序再试。",
    "memory_status_unavailable": "无法检查可用内存，本次未启动模型。",
    "warm_memory_pressure": "剩余内存或显存不足，已释放模型。本次没有重试。",
    "adapter_not_active": "运行器没有确认适配器生效，本次未使用基线替代。",
    "invalid_prompt": "请输入有效指令，UTF-8 字节数不超过 3000。",
    "invalid_image": "无法读取图片，或图片不是受支持的格式。",
    "image_file_too_large": "图片大于 12 MiB，请选择更小的图片。",
    "image_resolution_too_large": "图片像素数过高，请缩小后重试。",
    "pillow_required_for_images": "本机缺少 Pillow。仍可直接使用纯文本。",
    "inference_cancelled": "已停止推理。",
    "model_load_timeout": "加载超时，推理进程已关闭。",
    "inference_timeout": "生成超时，推理进程已关闭。",
    "model_process_exited": "模型进程未能启动或提前退出；请检查运行器和模型兼容性。",
    "empty_model_response": "模型没有返回可显示的文本。",
    "invalid_lab_text": "测试文字不能为空，UTF-8 字节数不能超过 512。",
    "unexpected_native_click_format": "模型没有返回一条可识别的坐标动作。",
    "coordinate_out_of_range": "模型坐标超出画面范围。",
    "coordinate_in_padding": "模型坐标落在截图留边，已拦截点击。",
    "focused_field_mismatch": "坐标未命中目标字段，已停止，不会填写文字。",
    "target_text_mismatch": "重新读取的字段内容与预期不一致。",
}
LAB_NODES = {
    "render_test_form": "生成测试画面", "observe": "观察测试表单", "build_context": "准备任务上下文",
    "propose": "模型定位", "parse": "解析模型动作", "map_coordinates": "坐标换算",
    "precheck": "操作前复核", "execute_sim": "操作测试表单", "verify_step": "核对步骤",
    "verify_final": "核对最终字段",
}


def default_profile() -> str:
    return "best-v6" if ADAPTER.is_file() else "base"


def default_accelerator() -> str:
    return "gpu" if find_runtime("gpu") else "cpu"


def launch_window() -> None:
    import tkinter as tk
    from tkinter import filedialog, simpledialog, ttk

    root = tk.Tk()
    root.title("Anywhere - GPU / CPU")
    root.geometry("740x620")
    root.minsize(560, 530)
    root.columnconfigure(0, weight=1)
    root.rowconfigure(0, weight=1)
    root.option_add("*Font", ("Microsoft YaHei UI", 10))
    style = ttk.Style(root)
    if "vista" in style.theme_names():
        style.theme_use("vista")
    style.configure("Heading.TLabel", font=("Segoe UI", 22, "bold"))
    style.configure("Muted.TLabel", foreground="#495760")

    panel = ttk.Frame(root, padding=(22, 18))
    panel.grid(sticky="nsew")
    panel.columnconfigure(0, weight=1)
    panel.rowconfigure(7, weight=1)
    ttk.Label(panel, text="Anywhere", style="Heading.TLabel").grid(row=0, column=0, sticky="w")
    ttk.Label(panel, text="本地视觉助手", style="Muted.TLabel").grid(row=1, column=0, sticky="w")

    controls = ttk.Frame(panel)
    controls.grid(row=2, column=0, sticky="ew", pady=(14, 4))
    ttk.Label(controls, text="模型").pack(side="left", padx=(0, 8))
    profile = tk.StringVar(value=PROFILES[default_profile()])
    chooser = ttk.Combobox(
        controls, textvariable=profile, values=list(PROFILES.values()), state="readonly", width=25,
    )
    chooser.pack(side="left")
    ttk.Label(controls, text="设备").pack(side="left", padx=(14, 6))
    accelerator = tk.StringVar(value=ACCELERATORS[default_accelerator()])
    device_select = ttk.Combobox(
        controls, textvariable=accelerator, values=list(ACCELERATORS.values()), state="readonly", width=15,
    )
    device_select.pack(side="left")

    image_path = None
    image_name = tk.StringVar(value="未选图片")
    attach = ttk.Frame(panel)
    attach.grid(row=3, column=0, sticky="ew", pady=(4, 7))
    attach.columnconfigure(2, weight=1)

    def select_image():
        nonlocal image_path
        selected = filedialog.askopenfilename(
            parent=root, title="选择一张本地图片",
            filetypes=[("图片", "*.png *.jpg *.jpeg *.webp")],
        )
        if selected:
            if image_path is None:
                release_model()
            image_path = Path(selected)
            image_name.set(image_path.name)
            clear.configure(state="normal")

    def clear_image():
        nonlocal image_path
        release_model()
        image_path = None
        image_name.set("未选图片")
        clear.configure(state="disabled")

    pick = ttk.Button(attach, text="选择图片", command=select_image)
    pick.grid(row=0, column=0)
    clear = ttk.Button(attach, text="移除", command=clear_image, state="disabled")
    clear.grid(row=0, column=1, padx=(5, 10))
    ttk.Label(attach, textvariable=image_name, style="Muted.TLabel", width=18).grid(row=0, column=2, sticky="w")
    lab_button = ttk.Button(attach, text="链路测试", command=lambda: start_lab())
    lab_button.grid(row=0, column=3, sticky="e")

    def test_cursor():
        from .interaction.cursor_dialog import open_cursor_dialog

        open_cursor_dialog(root, RUNTIME / "logs")

    cursor_button = ttk.Button(attach, text="光标测试", command=test_cursor)
    cursor_button.grid(row=0, column=4, sticky="e", padx=(6, 0))

    ttk.Label(panel, text="指令").grid(row=4, column=0, sticky="w")
    prompt = tk.Text(panel, height=4, wrap="word", padx=7, pady=6, undo=True)
    prompt.grid(row=5, column=0, sticky="ew", pady=(4, 7))
    prompt.insert("1.0", "请根据我提供的内容，给出一个可执行的下一步建议。")
    bar = ttk.Frame(panel)
    bar.grid(row=6, column=0, sticky="ew", pady=(0, 13))
    state = tk.StringVar(value="就绪")
    ttk.Label(bar, textvariable=state, style="Muted.TLabel").pack(side="left", padx=(0, 8))

    output_panel = ttk.Labelframe(panel, text="模型建议", padding=7)
    output_panel.grid(row=7, column=0, sticky="nsew")
    output_panel.columnconfigure(0, weight=1)
    output_panel.rowconfigure(0, weight=1)
    output = tk.Text(output_panel, height=7, wrap="word", padx=6, pady=6, state="disabled")
    output.grid(row=0, column=0, sticky="nsew")
    scroll = ttk.Scrollbar(output_panel, orient="vertical", command=output.yview)
    scroll.grid(row=0, column=1, sticky="ns")
    output.configure(yscrollcommand=scroll.set)
    detail = tk.StringVar(value="")
    ttk.Label(panel, textvariable=detail, style="Muted.TLabel", wraplength=500).grid(row=8, column=0, sticky="w", pady=(8, 0))

    events = Queue()
    service = DesktopInferenceService(on_release=lambda: events.put(("released", None)))
    future = None
    closing = False
    stop_requested = False

    def show(text):
        output.configure(state="normal")
        output.delete("1.0", "end")
        output.insert("1.0", text)
        output.configure(state="disabled")

    def release_model(_event=None):
        if future is None:
            service.stop()
            cancel_button.configure(state="disabled")

    def finish(retained):
        nonlocal future
        future = None
        run_button.configure(state="normal")
        cancel_button.configure(text="释放模型", state="normal" if retained else "disabled")
        chooser.configure(state="readonly")
        device_select.configure(state="readonly")
        pick.configure(state="normal")
        lab_button.configure(state="normal")
        cursor_button.configure(state="normal")
        clear.configure(state="normal" if image_path else "disabled")
        prompt.configure(state="normal")

    def poll():
        if closing:
            if service.join(0):
                root.destroy()
            else:
                root.after(75, poll)
            return
        released = False
        while True:
            try:
                kind, value = events.get_nowait()
            except Empty:
                break
            if kind == "update":
                if not stop_requested:
                    state.set({"model_load": "正在加载本地模型…", "lab_render": "正在生成测试画面…",
                               "lab_verify": "正在核对步骤与最终字段…"}.get(value, "正在运行本地模型…"))
            elif kind == "released":
                released = True
        if future is not None and future.done():
            retained = False
            try:
                value = future.result()
                if stop_requested:
                    raise CancelledError()
                retained = value.retained
                if isinstance(value, LabResult):
                    show_lab_result(value)
                else:
                    show(value.text)
                    state.set("已完成 · 模型待命" if retained else "已完成")
                    detail.set(" · ".join(timing_segments(value)) + f"\n日志 {value.log_path.name}")
            except (CancelledError, Rejected) as error:
                reason = "inference_cancelled" if isinstance(error, CancelledError) else str(error)
                state.set("已停止" if reason == "inference_cancelled" else "未完成")
                show(ERRORS.get(reason, f"本地推理未完成：{reason}"))
                logfile = getattr(error, "log_path", None)
                if logfile:
                    detail.set(f"日志 {logfile.name}")
            except Exception:
                state.set("未完成")
                show("本地推理遇到异常。请检查运行日志。")
            finish(retained)
        elif released and future is None:
            state.set("模型已释放")
            cancel_button.configure(state="disabled")
        root.after(75, poll)

    def timing_segments(value):
        device = f"{value.device} · {value.gpu_layers} 层" if value.gpu_layers else value.device
        timing = value.timings
        segments = [device, f"推理 {value.elapsed_s:.1f} 秒",
                    "复用模型" if timing.reused_engine else f"加载 {timing.startup_ms / 1000:.1f} 秒"]
        if timing.prompt_ms is not None:
            segments.append(f"提示处理 {timing.prompt_ms / 1000:.1f} 秒")
        if timing.decode_ms is not None:
            segments.append(f"生成 {timing.decode_ms / 1000:.1f} 秒")
        return segments

    def show_lab_result(value):
        record = value.result
        if record.status == Status.PASS and value.evidence is not None:
            fields = dict(value.evidence.fields)
            show(f"测试表单 · 已验证\n\nNotes input: {fields['editor']}\nReference input: {fields['other'] or '（空）'}")
            state.set("链路通过 · 模型待命" if value.retained else "链路通过")
        else:
            node = LAB_NODES.get(record.first_issue, record.first_issue or "最终状态")
            show(f"测试表单 · 未通过\n\n首个未通过节点：{node}\n原因：{ERRORS.get(record.reason, record.reason)}")
            state.set("链路未通过")
        segments = [f"链路总计 {record.elapsed_ms / 1000:.1f} 秒"]
        if value.inference:
            segments.extend(timing_segments(value.inference))
        detail.set(" · ".join(segments) + f"\n日志 {value.log_path.name}")

    def begin(text, *, lab):
        nonlocal future, stop_requested
        if future is not None:
            return
        chosen = next(key for key, label in PROFILES.items() if label == profile.get())
        chosen_device = next(key for key, label in ACCELERATORS.items() if label == accelerator.get())
        try:
            model = resolve_model(chosen, chosen_device)
            def update(node):
                events.put(("update", node))
            if lab:
                future = service.submit_workflow(lambda job: run_lab(job, model, text, keep_warm=True, update=update))
            else:
                future = service.submit(model, text, image_path, update=update)
        except InferenceError as error:
            state.set("模型未就绪")
            show(ERRORS.get(str(error), str(error)))
            return
        stop_requested = False
        show("")
        detail.set(model.name)
        state.set("正在检查资源…")
        run_button.configure(state="disabled")
        cancel_button.configure(text="停止", state="normal")
        chooser.configure(state="disabled")
        device_select.configure(state="disabled")
        pick.configure(state="disabled")
        lab_button.configure(state="disabled")
        cursor_button.configure(state="disabled")
        clear.configure(state="disabled")
        prompt.configure(state="disabled")

    def start():
        text = prompt.get("1.0", "end-1c")
        if not text.strip() or len(text.encode("utf-8")) > MAX_PROMPT_BYTES:
            show(ERRORS["invalid_prompt"])
            return
        begin(text, lab=False)

    def start_lab():
        if future is None:
            text = simpledialog.askstring("链路测试", "写入测试表单的文字", initialvalue="Anywhere", parent=root)
            if text is not None:
                begin(text, lab=True)

    def request_stop():
        nonlocal stop_requested
        if future is None:
            release_model()
        else:
            stop_requested = True
            state.set("正在停止…")
            cancel_button.configure(state="disabled")
            service.stop()

    def close():
        nonlocal closing
        closing = True
        run_button.configure(state="disabled")
        lab_button.configure(state="disabled")
        cursor_button.configure(state="disabled")
        cancel_button.configure(state="disabled")
        state.set("正在释放模型…")
        service.shutdown()

    run_button = ttk.Button(bar, text="生成建议", command=start)
    cancel_button = ttk.Button(bar, text="释放模型", command=request_stop, state="disabled")
    run_button.pack(side="right")
    cancel_button.pack(side="right", padx=(0, 6))
    chooser.bind("<<ComboboxSelected>>", release_model)
    device_select.bind("<<ComboboxSelected>>", release_model)
    root.protocol("WM_DELETE_WINDOW", close)
    root.after(75, poll)
    try:
        root.mainloop()
    finally:
        service.shutdown()
        service.join()


def main() -> int:
    parser = argparse.ArgumentParser(description="Anywhere native desktop application")
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--prompt", help="Run one headless request with the same native backend")
    modes.add_argument("--chain-test", metavar="TEXT", help="Fill and verify an isolated form with real model grounding")
    parser.add_argument("--swap-fields", action="store_true", help="Reverse the isolated form's field order")
    parser.add_argument("--model", choices=tuple(PROFILES), default=default_profile())
    parser.add_argument("--accelerator", choices=tuple(ACCELERATORS), default=default_accelerator())
    parser.add_argument("--image", type=Path)
    parser.add_argument("--tokens", type=int, default=128)
    args = parser.parse_args()
    if args.swap_fields and args.chain_test is None:
        parser.error("--swap-fields requires --chain-test")
    if args.chain_test is not None and args.image is not None:
        parser.error("--chain-test uses its own isolated form and does not accept --image")
    if args.prompt is None and args.chain_test is None:
        launch_window()
        return 0
    job = InferenceJob()
    try:
        model = resolve_model(args.model, args.accelerator)
        if args.chain_test is not None:
            lab = run_lab(job, model, args.chain_test, swap_fields=args.swap_fields)
        else:
            result = job.run(model, args.prompt, args.image, tokens=args.tokens)
    except KeyboardInterrupt:
        job.cancel()
        return 130
    except Rejected as error:
        print(f"Anywhere: {error} {getattr(error, 'log_path', '')}", file=sys.stderr)
        return 1
    if args.chain_test is not None:
        print(json.dumps({
            **asdict(lab.result), "simulation_only": True, "log": str(lab.log_path),
            "inference_log": str(lab.inference.log_path) if lab.inference else None,
            "adapter_verified": lab.inference.adapter_verified if lab.inference else False,
        }, ensure_ascii=True))
        return 0 if lab.result.status == Status.PASS else 1
    print(json.dumps({
        "model": result.model, "adapter_verified": result.adapter_verified,
        "device": result.device, "gpu_layers": result.gpu_layers,
        "text": result.text, "elapsed_s": result.elapsed_s, "log": str(result.log_path),
        "timings": asdict(result.timings),
    }, ensure_ascii=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
