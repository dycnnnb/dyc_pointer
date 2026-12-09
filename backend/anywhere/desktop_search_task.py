"""Run an approved app-opening or Edge search workflow on the real desktop."""

from contextlib import ExitStack
import json
from time import monotonic

from .contracts import Rejected, Status
from .diagnostics import RunLog
from .interaction.cursor import CursorError, STEP_MS, inside, trajectory
from .interaction.edge_search import EdgeSearch
from .interaction.foreground import encode_capture, normalized_name
from .interaction.search_ocr import SearchText, recognize_app
from .interaction.win_click import ClickDispatchError
from .model.desktop_runtime import RUNTIME, InferenceError
from .model.output_parser import NATIVE_CLICK_GRAMMAR, parse_native_click
from .perception.coordinates import to_screen


def _grounding_prompt(name):
    return (f"Click the app result labeled {json.dumps(name, ensure_ascii=False)}. Pick one point on that label. "
            "Return Click at coordinates (x, y), with x and y normalized from 0 to 1 relative to the image. "
            "If the label is not visible, return Not found.")


def _offset(rect, x, y):
    l, t, r, b = rect
    return l + x, t + y, r + x, b + y


def _expand(rect, margin, limits):
    l, t, r, b = rect
    x, y, x2, y2 = limits
    return max(x, l-margin), max(y, t-margin), min(x2, r+margin), min(y2, b+margin)


def _read_app(image, region, frame, names):
    try:
        result = recognize_app(image, names, frame.dpi / 96)
    except Exception as error:
        raise Rejected("search_ocr_unavailable") from error
    return SearchText(result.name, _offset(result.rect, *region[:2])) if result else None


def execute_search(job, model, plan, *, driver, stopped, dispatch, update):
    from PIL import ImageChops, ImageStat

    states = ["pending"] * len(plan.steps)
    stage = 0
    sent = False
    submitted = False
    started = monotonic()

    def guard():
        if stopped.is_set() or driver.escape_pressed():
            raise InferenceError("inference_cancelled")
        job.ensure_active()

    def wait(probe, seconds, error):
        deadline = monotonic() + seconds
        while monotonic() < deadline:
            guard()
            if value := probe():
                return value
            stopped.wait(0.18)
        raise Rejected(error)

    with RunLog(RUNTIME / "logs") as log, ExitStack() as windows:
        def step(index, state, reason):
            nonlocal stage
            stage = index
            states[index] = state
            update(tuple(states))
            if state != "running":
                code = {"done": Status.PASS, "failed": Status.FAIL, "unknown": Status.UNKNOWN, "stopped": Status.SKIPPED}[state]
                log.write("windows_search_step", code, reason, (monotonic()-started)*1000, task_id=log.run_id, step=index+1)

        try:
            step(0, "running", "open_search")
            guard()
            dispatch(driver.open_search)

            def ready_search():
                frame = driver.search_frame()
                return frame if frame and driver.input_value(frame) is not None else None

            frame = wait(ready_search, 5, "search_window_not_ready")
            step(0, "done", "trusted_search_input_focused")
            step(1, "running", "type_app_name")
            guard()
            query = f"apps:{plan.query}"
            dispatch(lambda: driver.type_query(frame, query))
            wait(lambda: normalized_name(driver.input_value(frame) or "") == normalized_name(query),
                 4, "search_query_not_verified")
            step(1, "done", "search_query_verified")
            step(2, "running", "locate_and_click_app")
            l, t, r, b = frame.rect
            scale = frame.dpi / 96
            # Only the result list, not the query or right-side action buttons.
            region = (l + round(24*scale), t + round(115*scale), (l+r)//2 - round(9*scale), b - round(25*scale))
            layout = windows.enter_context(driver.clear_search_area(frame, region))
            log.write("chat_overlay", Status.PASS, layout, (monotonic()-started)*1000,
                      task_id=log.run_id, step=3)
            start_point = driver.cursor()

            def locate_visible_app():
                with driver.capture(frame, region) as image:
                    return _read_app(image, region, frame, plan.names)

            settle_until = monotonic() + 1.2

            def first_visible_app():
                try:
                    return locate_visible_app()
                except CursorError as error:
                    # Search's opening transition can briefly fail hit testing before the list is visible.
                    if str(error) != "task_window_covered" or monotonic() >= settle_until:
                        raise
                    return None

            card = wait(first_visible_app, 8, "search_no_unique_app")
            # The model sees only the interior around the verified result label, not its neighbours.
            crop = hit = _expand(card.rect, round(7*scale), region)
            with driver.capture(frame, crop) as image:
                content, geometry = encode_capture(image, frame, crop, min_short_edge=96)
                guard()
                prompt = _grounding_prompt(card.name)
                warm = job.is_warm
                try:
                    result = job.run(model, prompt, content, tokens=36, temperature=0.0,
                                     grammar=NATIVE_CLICK_GRAMMAR, keep_warm=True)
                except InferenceError as error:
                    if not warm or str(error) not in {"warm_memory_pressure", "adapter_mode_not_verified"}:
                        raise
                    # Runtime has already reaped the unusable server; no cursor action has happened yet.
                    guard()
                    result = job.run(model, prompt, content, tokens=36, temperature=0.0,
                                     grammar=NATIVE_CLICK_GRAMMAR)
                guard()
                if not result.adapter_verified:
                    raise Rejected("adapter_not_verified")
                trace = {"crop": crop, "inference_log": result.log_path.name}
                try:
                    if result.text == "Not found":
                        raise Rejected("search_model_target_not_found")
                    point = to_screen(parse_native_click(result.text), geometry)
                    if not inside(point, hit) or not driver.hit(point, frame.hwnd):
                        raise Rejected("search_model_point_outside")
                except Rejected as error:
                    log.write("best_v6_point", Status.FAIL, str(error), (monotonic()-started)*1000,
                              task_id=log.run_id, step=3, details={**trace, "returned_chars": len(result.text)})
                    raise
                log.write("best_v6_point", Status.PASS, "mapped_model_point", (monotonic()-started)*1000,
                          task_id=log.run_id, step=3, details={**trace, "point": point})
                with driver.capture(frame, crop) as fresh, ImageChops.difference(image, fresh) as diff:
                    if max(ImageStat.Stat(diff).mean) > 8:
                        raise Rejected("task_screen_changed")

            if not (monitor := driver.monitor(start_point)) or driver.monitor(point) != monitor:
                raise Rejected("search_cursor_other_monitor")
            previous = start_point
            for destination in trajectory(start_point, point):
                stopped.wait(STEP_MS / 1000)
                guard()
                driver.ensure_frame(frame)
                if driver.cursor() != previous or driver.buttons_down():
                    raise Rejected("cursor_user_interrupted")
                if driver.monitor(destination) != monitor or not driver.hit(point, frame.hwnd):
                    raise Rejected("search_result_covered")
                driver.move(destination)
                previous = destination

            # Re-read the actual row after hover, then verify position immediately before sending.
            current = locate_visible_app()
            if (current is None or normalized_name(current.name) != normalized_name(card.name)
                    or any(abs(a-b) > 3*scale for a, b in zip(current.rect, card.rect))):
                raise Rejected("task_screen_changed")

            def click():
                guard()
                driver.ensure_frame(frame)
                if driver.buttons_down() or driver.cursor() != point or not driver.hit(point, frame.hwnd):
                    raise Rejected("cursor_user_interrupted")
                driver.send_left_click()

            dispatch(click)
            sent = True
            step(2, "done", "verified_model_point_clicked")
            step(3, "running", "verify_target_window")
            if plan.is_edge:
                edge = EdgeSearch(driver)
                browser = wait(lambda: edge.opened_frame(frame), 14, "search_app_not_verified")
            else:
                wait(lambda: driver.app_visible(frame, plan.names), 9, "search_app_not_verified")
            step(3, "done", "named_foreground_window_verified")
            if plan.search_term is not None:
                term = plan.search_term
                step(4, "running", "prepare_edge_search_tab")
                original = wait(lambda: edge.selected_tab(browser), 6, "edge_tab_not_ready")
                dispatch(lambda: edge.new_tab(browser, original))

                def new_tab():
                    selected = edge.selected_tab(browser)
                    return selected if selected and selected != original else None

                tab = wait(new_tab, 7, "edge_tab_not_ready")
                dispatch(lambda: edge.focus_search(browser, tab))
                wait(lambda: edge.address(browser, tab, focused=True) in ("", "?", "? "),
                     5, "edge_search_field_not_ready")
                step(4, "done", "new_edge_tab_and_search_field_verified")
                step(5, "running", "submit_edge_search")
                dispatch(lambda: edge.type_search(browser, tab, term))
                wait(lambda: edge.search_text_verified(browser, tab, term),
                     5, "edge_search_text_not_verified")
                dispatch(lambda: edge.submit(browser, tab, term))
                submitted = True
                step(5, "done", "verified_query_submitted")
                step(6, "running", "verify_edge_results")
                wait(lambda: edge.results_visible(browser, tab, term), 22, "edge_search_results_not_verified")
                step(6, "done", "result_url_and_document_verified")
                return {"opened": plan.target, "searched": True, "states": states, "log": log.path.name}
            return {"opened": plan.target, "states": states, "log": log.path.name}
        except (OSError, Rejected) as error:
            code = str(error) if isinstance(error, Rejected) else "search_io_error"
            sent = sent or (isinstance(error, ClickDispatchError) and bool(error.events))
            terminal = "unknown" if submitted or (sent and stage <= 3) else "stopped" if code == "inference_cancelled" else "failed"
            step(stage, terminal, code)
            return {"error": code, "clicked": sent, "states": states, "log": log.path.name}
