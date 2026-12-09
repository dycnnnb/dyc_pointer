from dataclasses import dataclass
from math import floor, isfinite

from ..contracts import CoordinateSpace, NormalizedPoint, Rejected


@dataclass(frozen=True)
class Geometry:
    origin: tuple[int, int]
    capture_size: tuple[int, int]
    dpi: tuple[int, int]
    crop: tuple[int, int, int, int]  # x, y, width, height in capture pixels
    resized_size: tuple[int, int]
    padding: tuple[int, int, int, int]  # left, top, right, bottom

    def __post_init__(self) -> None:
        width, height = self.capture_size
        x, y, crop_width, crop_height = self.crop
        dimensions = (*self.capture_size, *self.dpi, crop_width, crop_height, *self.resized_size)
        offsets = (x, y, *self.padding)
        if (
            any(type(value) is not int for value in (*dimensions, *offsets, *self.origin))
            or min(dimensions) < 1
            or min(offsets) < 0
            or x + crop_width > width
            or y + crop_height > height
        ):
            raise Rejected("invalid_geometry")

    @property
    def canvas_size(self) -> tuple[int, int]:
        left, top, right, bottom = self.padding
        width, height = self.resized_size
        return width + left + right, height + top + bottom


@dataclass(frozen=True)
class Observation:
    observation_id: str
    window_id: str
    geometry: Geometry


def checked_normalized(value: object) -> float:
    if type(value) not in (float, int):
        raise Rejected("invalid_coordinate")
    if not 0 <= value <= 1 or not isfinite(value):
        raise Rejected("coordinate_out_of_range")
    return float(value)


def to_screen(point: NormalizedPoint, geometry: Geometry) -> tuple[int, int]:
    x, y = checked_normalized(point.x), checked_normalized(point.y)
    width, height = geometry.capture_size
    if point.space == CoordinateSpace.CAPTURE_NORMALIZED:
        local_x, local_y = x * (width - 1), y * (height - 1)
    elif point.space == CoordinateSpace.CANVAS_NORMALIZED:
        canvas_width, canvas_height = geometry.canvas_size
        px, py = x * (canvas_width - 1), y * (canvas_height - 1)
        left, top, _, _ = geometry.padding
        resized_width, resized_height = geometry.resized_size
        # Pixel centers use integer coordinates; padding boundaries are half a pixel away.
        if not (
            left - 0.5 <= px < left + resized_width - 0.5
            and top - 0.5 <= py < top + resized_height - 0.5
        ):
            raise Rejected("coordinate_in_padding")
        crop_x, crop_y, crop_width, crop_height = geometry.crop
        local_x = crop_x + (px - left + 0.5) * crop_width / resized_width - 0.5
        local_y = crop_y + (py - top + 0.5) * crop_height / resized_height - 0.5
    else:
        raise Rejected("unknown_coordinate_space")

    pixel_x, pixel_y = floor(local_x + 0.5), floor(local_y + 0.5)
    if not (0 <= pixel_x < width and 0 <= pixel_y < height):
        raise Rejected("mapped_coordinate_out_of_capture")
    origin_x, origin_y = geometry.origin
    return origin_x + pixel_x, origin_y + pixel_y
