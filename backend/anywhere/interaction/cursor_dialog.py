"""Run explicit cursor movement or a single test click in an owned window."""

from pathlib import Path
from tkinter import StringVar, Toplevel, Label, ttk

from ..contracts import Status
from ..diagnostics import RunLog
from .click import ClickAttempt
from .cursor import CursorError, CursorRun, STEP_MS
from .win_cursor import WinCursor


FAILURES = {
    "cursor_start_not_in_test_window": "光标必须先在测试窗口内。",
    "cursor_target_covered": "目标被遮挡，已停止。",
    "cursor_focus_changed": "测试窗口失去焦点，已停止。",
    "cursor_target_changed": "测试窗口或目标位置发生变化，已停止。",
    "cursor_user_interrupted": "检测到手动移动光标，已停止。",
    "cursor_button_held": "检测到鼠标按键被按住，已停止。",
    "cursor_path_outside_test_window": "轨迹经过测试窗口之外或被遮挡，已停止。",
    "cursor_move_unverified": "系统落点与预期不同，已停止。",
    "cursor_cancelled": "已停止。",
    "cursor_timeout": "移动超时，已停止。",
    "click_landing_changed": "点击前落点变化，未发送点击。",
    "click_other_control_has_capture": "其他控件正在捕获鼠标，未发送点击。",
    "click_receipt_unavailable": "无法监听测试控件，未发送点击。",
    "click_input_rejected": "Windows 未接受点击，未重试。",
    "click_partial_input": "Windows 只接受了部分事件，点击未验证。",
    "click_receipt_timeout": "已发送点击，但未收到目标回执，未重试。",
    "click_sent_confirmation_stopped": "点击已经发出，已停止等待回执。",
}


def open_cursor_dialog(parent, log_directory: Path) -> None:
    dialog = Toplevel(parent)
    dialog.title("Anywhere · 光标测试")
    dialog.transient(parent)
    dialog.geometry("420x255")
    dialog.resizable(False, False)
    dialog.columnconfigure(0, weight=1)
    dialog.rowconfigure(0, weight=1)
    panel = ttk.Frame(dialog, padding=18)
    panel.grid(sticky="nsew")
    panel.columnconfigure(0, weight=1)

    target = Label(panel, text="测试目标", width=30, height=5, background="#e5f2ef", foreground="#193c35",
                   highlightbackground="#287063", highlightcolor="#287063", highlightthickness=2)
    target.grid(row=0, column=0, sticky="ew")
    status = StringVar(dialog, value="待操作 · 仅限测试窗口")
    log_name = StringVar(dialog, value="")
    ttk.Label(panel, textvariable=status, wraplength=370).grid(row=1, column=0, sticky="w", pady=(10, 2))
    ttk.Label(panel, textvariable=log_name).grid(row=2, column=0, sticky="w")
    controls = ttk.Frame(panel)
    controls.grid(row=3, column=0, sticky="e", pady=(10, 0))

    run: CursorRun | None = None
    click: ClickAttempt | None = None
    click_requested = False
    log: RunLog | None = None
    scheduled = None

    def finish(result: Status | None = None) -> None:
        nonlocal run, click, log, scheduled
        if scheduled is not None:
            dialog.after_cancel(scheduled)
            scheduled = None
        if click is not None:
            if result == Status.PASS:
                target.configure(text="已收到一次左键单击")
                status.set("单击已验证 · 测试控件已收到按下和抬起")
            elif result is not None:
                status.set(FAILURES.get(click.reason, f"单击未验证：{click.reason}"))
            click.close()
            click = None
        elif result == Status.PASS and run is not None:
            x, y = run.target.point
            status.set(f"落点已验证：({x}, {y}) · 未点击")
        elif result == Status.FAIL and run is not None:
            status.set(FAILURES.get(run.reason, f"无法移动光标：{run.reason}"))
        if log is not None:
            log.__exit__(None, None, None)
            log = None
        run = None

    def refresh_controls() -> None:
        start_button.configure(state="disabled" if run is not None else "normal")
        click_button.configure(state="disabled" if run is not None else "normal")
        stop_button.configure(state="normal" if run is not None else "disabled")

    def diagnostics_failed() -> None:
        sent = click is not None and click.events_sent > 0
        finish()
        status.set("点击已发出，但无法记录验证结果。" if sent else "无法写入诊断日志，已停止。")
        refresh_controls()

    def tick() -> None:
        nonlocal scheduled, click
        scheduled = None
        if run is None:
            return
        try:
            if click is not None:
                result = click.poll()
            else:
                result = run.tick()
                if result == Status.PASS and click_requested:
                    click = ClickAttempt(run)
                    status.set("正在核对落点并发送单击…")
                    result = click.dispatch()
            if result is None:
                scheduled = dialog.after(STEP_MS, tick)
            else:
                finish(result)
                refresh_controls()
        except OSError:
            diagnostics_failed()

    def start(*, send_click: bool = False) -> None:
        nonlocal run, log, scheduled, click_requested
        if run is not None:
            return
        log_name.set("")
        target.configure(text="测试目标")
        click_requested = send_click
        try:
            driver = WinCursor()
            window = driver.root_window(dialog.winfo_id())
            log = RunLog(log_directory).__enter__()
            log_name.set(f"日志 {log.path.name}")
            run = CursorRun(driver, window, target.winfo_id(), log)
            result = run.start()
            if result is not None:
                finish(result)
            else:
                status.set("正在移动光标…")
                scheduled = dialog.after(STEP_MS, tick)
            refresh_controls()
        except CursorError as error:
            finish()
            status.set(f"无法初始化 Windows 光标：{error}")
            refresh_controls()
        except OSError:
            diagnostics_failed()

    def stop(_event=None) -> None:
        if run is not None:
            try:
                finish(click.cancel() if click is not None else run.cancel())
            except OSError:
                diagnostics_failed()
            refresh_controls()

    def close() -> None:
        stop()
        dialog.destroy()

    def destroyed(event) -> None:
        if event.widget is dialog:
            finish()

    def target_released(event) -> None:
        if (click is not None and not event.send_event and event.widget is target
                and 0 <= event.x < target.winfo_width() and 0 <= event.y < target.winfo_height()):
            click.target_released()

    start_button = ttk.Button(controls, text="移动光标", command=start)
    start_button.pack(side="left")
    click_button = ttk.Button(controls, text="单击目标", command=lambda: start(send_click=True))
    click_button.pack(side="left", padx=(6, 0))
    stop_button = ttk.Button(controls, text="停止", command=stop, state="disabled")
    stop_button.pack(side="left", padx=(6, 0))
    ttk.Button(controls, text="关闭", command=close).pack(side="left", padx=(6, 0))
    dialog.protocol("WM_DELETE_WINDOW", close)
    dialog.bind("<Escape>", stop)
    dialog.bind("<Destroy>", destroyed, add=True)
    target.bind("<ButtonRelease-1>", target_released, add=True)
    dialog.wait_visibility()
    dialog.grab_set()
