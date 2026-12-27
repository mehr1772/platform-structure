"""Desktop client structural skeleton (non-runnable template).

Contains no API keys, no live server URLs, and no network implementation.
Hotkeys represented here:
  - Alt+L: capture & request analysis
  - Hold Alt+Z: show answer indicator overlay
  - Alt+P: ping indicator
  - Alt+M: quit & cleanup local session files
"""

from dataclasses import dataclass
from typing import Optional, Tuple

HOTKEY_CAPTURE = "alt+l"
HOTKEY_SHOW_DOT = "alt+z"
HOTKEY_PING = "alt+p"
HOTKEY_QUIT = "alt+m"

BACKEND_PLACEHOLDER_URL = "https://example.invalid"


@dataclass
class AnalysisResult:
    """Normalized output contract returned by a future backend adapter."""

    transcribed: str = ""
    subject: str = ""
    reason: str = ""
    answer_label: str = ""
    answer_text: str = ""
    confidence: float = 0.0
    x_1000: int = -1
    y_1000: int = -1


class ScreenCaptureService:
    """Captures the active monitor under the cursor and encodes image bytes."""

    def capture_active_monitor(self) -> Tuple[bytes, str, int, int, int, int]:
        raise NotImplementedError("Template stub: implement monitor capture.")


class BackendClientStub:
    """Placeholder contract for communicating with a user-hosted backend."""

    def __init__(self, base_url: str = BACKEND_PLACEHOLDER_URL, token: str = "<YOUR_TOKEN>"):
        self.base_url = base_url
        self.token = token

    def solve_image(self, image_bytes: bytes, mime_type: str) -> AnalysisResult:
        raise NotImplementedError("Template stub: no server connection configured.")

    def send_session_heartbeat(self, pathway_code: str, session_key: str, event: str = "heartbeat") -> dict:
        raise NotImplementedError("Template stub: no server connection configured.")


class DotOverlayController:
    """Manages temporary on-screen status and answer-position overlay dots."""

    def show_capture_feedback(self, center: Tuple[int, int]) -> None:
        raise NotImplementedError("Template stub: implement overlay window.")

    def show_answer_dot(self, x: int, y: int) -> None:
        raise NotImplementedError("Template stub: implement hold-to-reveal overlay.")

    def hide_all(self) -> None:
        raise NotImplementedError("Template stub: implement overlay cleanup.")


class HelperAppSkeleton:
    """Top-level orchestrator wiring hotkeys, capture, backend stub, and cleanup."""

    def __init__(self) -> None:
        self.capture = ScreenCaptureService()
        self.client = BackendClientStub()
        self.overlay = DotOverlayController()
        self.pending_coords: Optional[Tuple[int, int]] = None

    def on_alt_l(self) -> None:
        raise NotImplementedError("Template stub: trigger capture and solve pipeline.")

    def on_alt_z(self) -> None:
        raise NotImplementedError("Template stub: reveal dot while key is held.")

    def on_alt_p(self) -> None:
        raise NotImplementedError("Template stub: show quick ping indicator.")

    def on_alt_m(self) -> None:
        raise NotImplementedError("Template stub: close app and clear local session state.")


if __name__ == "__main__":
    print("Platform structure skeleton only (not connected to any API or server).")
