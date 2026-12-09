"""Local recognition of the app title and type label in an actual Search screenshot."""

from dataclasses import dataclass
import re

from .cursor import Rect
from .foreground import normalized_name


@dataclass(frozen=True)
class SearchText:
    name: str
    rect: Rect


def _join_cjk(text):
    return re.sub(r"(?<=[\u3400-\u9fff])\s+(?=[\u3400-\u9fff])", "", text)


def _name(text):
    return _join_cjk(normalized_name(text))


def app_headings(lines):
    return [line for line in lines if ("best match" in _name(line.name) and "app" in _name(line.name))
            or ("\u5e94\u7528" in _name(line.name) and "\u6700\u4f73\u5339\u914d" in _name(line.name))]


def find_app_card(lines, names, scale: float) -> SearchText | None:
    valid_names = {_name(name) for name in names}
    headings = app_headings(lines)
    if len(headings) != 1:
        return None
    heading = headings[0].rect
    candidates = []
    for line in lines:
        if _name(line.name) not in valid_names:
            continue
        l, t, _, _ = line.rect
        if 0 <= l - heading[0] <= 135 * scale and 0 <= t - heading[3] <= 65 * scale:
            candidates.append(SearchText(_join_cjk(line.name), line.rect))
    return candidates[0] if len(candidates) == 1 else None


def recognize_app(image, names, scale: float) -> SearchText | None:
    from PIL import Image, ImageOps

    readings = read_lines(image)
    for lines in readings:
        if card := find_app_card(lines, names, scale):
            return card
    for lines in readings:
        headings = app_headings(lines)
        if len(headings) != 1:
            continue
        x0, _, _, y0 = headings[0].rect
        left, top, right, bottom = (x0 + round(47*scale), y0 + round(16*scale),
                                    min(image.width, x0 + round(263*scale)), min(image.height, y0 + round(62*scale)))
        if left >= right or top >= bottom:
            continue
        # Small CJK names can disappear from full-list OCR. Upscale the real first row for a second read.
        for shift, zoom in ((1, 2), (0, 2), (1, 3), (0, 3)):
            x, y = left + shift, top + shift
            if x >= right or y >= bottom - shift:
                continue
            with image.crop((x, y, right, bottom - shift)) as row:
                enlarged = row.convert("L").resize((zoom * row.width, zoom * row.height), Image.Resampling.LANCZOS)
                contrast = ImageOps.invert(ImageOps.autocontrast(enlarged))
                prepared = ImageOps.expand(contrast, border=24, fill=255)
                for detected in read_lines(prepared):
                    normalized = [headings[0]]
                    for text in detected:
                        mapped = tuple(round((value - 24) / zoom) + origin for value, origin in zip(text.rect, (x, y, x, y)))
                        normalized.append(SearchText(text.name, mapped))
                    if card := find_app_card(normalized, names, scale):
                        return card
    return None


def read_lines(image):
    from winrt.runtime import ApartmentType, init_apartment, uninit_apartment
    from winrt.windows.globalization import Language
    from winrt.windows.graphics.imaging import BitmapAlphaMode, BitmapPixelFormat, SoftwareBitmap
    from winrt.windows.media.ocr import OcrEngine
    from winrt.windows.foundation import AsyncStatus
    import winrt.windows.storage.streams  # Required for IBuffer projection.

    init_apartment(ApartmentType.MULTI_THREADED)
    try:
        engines = [engine for tag in ("zh-Hans", "en-US") if (engine := OcrEngine.try_create_from_language(Language(tag)))]
        if not engines:
            engine = OcrEngine.try_create_from_user_profile_languages()
            if engine:
                engines.append(engine)
        if not engines:
            raise RuntimeError("No Windows OCR language is installed")
        bitmap = SoftwareBitmap.create_copy_from_buffer(image.convert("RGBA").tobytes(), BitmapPixelFormat.RGBA8,
                                                        image.width, image.height, BitmapAlphaMode.IGNORE)
        readings = []
        try:
            for engine in engines:
                operation = engine.recognize_async(bitmap)
                if operation.wait(3) != AsyncStatus.COMPLETED:
                    operation.cancel()
                    raise RuntimeError("Windows OCR did not complete")
                result = operation.get_results()
                lines = []
                for line in result.lines:
                    boxes = [word.bounding_rect for word in line.words]
                    if boxes:
                        lines.append(SearchText(line.text, (round(min(b.x for b in boxes)), round(min(b.y for b in boxes)),
                                                           round(max(b.x+b.width for b in boxes)), round(max(b.y+b.height for b in boxes)))))
                readings.append(lines)
        finally:
            bitmap.close()
        return readings
    finally:
        uninit_apartment()
