"""Windows Desktop Client for Platform Structure.

Hotkeys:
  - Alt+L: capture active monitor under cursor and send to backend /solve
  - Hold Alt+Z: show answer dot overlay at predicted (x_1000, y_1000)
  - Alt+P: ping backend /health and show status dot
  - Alt+M: quit, clean up temporary/session files, and exit
"""

from __future__ import annotations

import argparse
import base64
import ctypes
import io
import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional, Tuple

import mss
import requests
from PIL import Image
from pynput import keyboard, mouse

from key_pool import load_env_file

try:
    import tkinter as tk
except ImportError:
    tk = None  # type: ignore


def enable_windows_dpi_awareness() -> None:
    """Ensure mss physical monitor pixels match Tkinter window coordinates on Windows."""
    if os.name != "nt":
        return
    try:
        ctypes.windll.shcore.SetProcessDpiAwareness(2)  # PROCESS_PER_MONITOR_DPI_AWARE
    except Exception:
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:
            pass


# Windows Virtual Key codes + Latin/Cyrillic fallbacks so hotkeys work on ANY keyboard layout (EN/RU/UZ)
VK_L = 0x4C
VK_Z = 0x5A
VK_P = 0x50
VK_M = 0x4D
ALT_VKS = {18, 164, 165}  # VK_MENU, VK_LMENU, VK_RMENU

CHAR_TO_ACTION = {
    "l": "l",
    "д": "l",
    "z": "z",
    "я": "z",
    "p": "p",
    "з": "p",
    "m": "m",
    "ь": "m",
}

VK_TO_ACTION = {
    VK_L: "l",
    VK_Z: "z",
    VK_P: "p",
    VK_M: "m",
}


@dataclass
class AnalysisResult:
    transcribed: str = ""
    subject: str = ""
    reason: str = ""
    answer_label: str = ""
    answer_text: str = ""
    confidence: float = 0.0
    x_1000: int = -1
    y_1000: int = -1


class ScreenCaptureService:
    """Captures the active monitor under the cursor and encodes PNG bytes."""

    def __init__(self) -> None:
        self._mouse = mouse.Controller()

    def get_active_monitor_bounds(self) -> Tuple[int, int, int, int]:
        cx, cy = self._mouse.position
        with mss.mss() as sct:
            monitors = sct.monitors[1:] or [sct.monitors[0]]
            chosen = monitors[0]
            for mon in monitors:
                if (
                    mon["left"] <= cx < mon["left"] + mon["width"]
                    and mon["top"] <= cy < mon["top"] + mon["height"]
                ):
                    chosen = mon
                    break
            return (
                int(chosen["left"]),
                int(chosen["top"]),
                int(chosen["width"]),
                int(chosen["height"]),
            )

    def capture_active_monitor(self) -> Tuple[bytes, str, int, int, int, int]:
        cx, cy = self._mouse.position
        with mss.mss() as sct:
            monitors = sct.monitors[1:] or [sct.monitors[0]]
            chosen = monitors[0]
            for mon in monitors:
                if (
                    mon["left"] <= cx < mon["left"] + mon["width"]
                    and mon["top"] <= cy < mon["top"] + mon["height"]
                ):
                    chosen = mon
                    break

            shot = sct.grab(chosen)
            img = Image.frombytes("RGB", shot.size, shot.rgb)
            # Downscale oversized 4K screenshots for fast upload while preserving layout coordinates
            max_dim = 1920
            if img.width > max_dim or img.height > max_dim:
                img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=85, optimize=True)
            return (
                buf.getvalue(),
                "image/jpeg",
                int(chosen["left"]),
                int(chosen["top"]),
                int(chosen["width"]),
                int(chosen["height"]),
            )


class BackendClient:
    """Communicates with the configured Backend Worker (/health, /session, /solve)."""

    def __init__(self, base_url: str, access_token: str = "") -> None:
        self.base_url = base_url.rstrip("/")
        self.access_token = access_token.strip()

    def _headers(self) -> dict:
        h = {
            "Content-Type": "application/json",
            "User-Agent": "platform-desktop-client/1.0",
        }
        if self.access_token and not self.access_token.startswith("<YOUR_"):
            h["Authorization"] = f"Bearer {self.access_token}"
        return h

    def health(self) -> bool:
        try:
            r = requests.get(
                f"{self.base_url}/health",
                headers={"User-Agent": "platform-desktop-client/1.0"},
                timeout=6,
            )
            return r.status_code == 200 and r.json().get("ok") is True
        except Exception:
            return False

    def solve_image(self, image_bytes: bytes, mime_type: str = "image/jpeg") -> AnalysisResult:
        payload = {
            "image_base64": base64.b64encode(image_bytes).decode("ascii"),
            "mime_type": mime_type,
            "prompt": (
                "Look at this screenshot. Identify the active question/task and find the correct answer. "
                "Set x_1000 (0..1000 horizontal) and y_1000 (0..1000 vertical) to point directly at the "
                "correct answer option/button/text on the screenshot."
            ),
        }
        r = requests.post(
            f"{self.base_url}/solve",
            json=payload,
            headers=self._headers(),
            timeout=35,
        )
        r.raise_for_status()
        data = r.json().get("result", {})
        return AnalysisResult(
            transcribed=str(data.get("transcribed", "")),
            subject=str(data.get("subject", "")),
            reason=str(data.get("reason", "")),
            answer_label=str(data.get("answer_label", "")),
            answer_text=str(data.get("answer_text", "")),
            confidence=float(data.get("confidence", 0.0) or 0.0),
            x_1000=int(data.get("x_1000", -1)),
            y_1000=int(data.get("y_1000", -1)),
        )


class DotOverlayController:
    """Thread-safe Tkinter overlay dot controller."""

    def __init__(self) -> None:
        self._cmd_queue: queue.Queue = queue.Queue()
        self._root = None
        self._win = None
        self._canvas = None

    def start_mainloop(self, on_ready: Optional[callable] = None) -> None:
        if tk is None:
            if on_ready:
                threading.Thread(target=on_ready, daemon=True).start()
            while True:
                cmd = self._cmd_queue.get()
                if cmd[0] == "quit":
                    break
            return

        self._root = tk.Tk()
        self._root.withdraw()
        self._win = tk.Toplevel(self._root)
        self._win.overrideredirect(True)
        self._win.attributes("-topmost", True)
        try:
            self._win.attributes("-alpha", 0.92)
        except Exception:
            pass
        self._win.configure(bg="#000001")
        try:
            self._win.wm_attributes("-transparentcolor", "#000001")
        except Exception:
            pass

        self._canvas = tk.Canvas(
            self._win, width=32, height=32, bg="#000001", highlightthickness=0
        )
        self._canvas.pack()
        self._win.withdraw()

        if on_ready:
            self._root.after(150, lambda: threading.Thread(target=on_ready, daemon=True).start())

        self._poll()
        self._root.mainloop()

    def _poll(self) -> None:
        try:
            while True:
                cmd = self._cmd_queue.get_nowait()
                action = cmd[0]
                if action == "show":
                    _, x, y, color, radius = cmd
                    self._draw_dot(x, y, color, radius)
                elif action == "hide":
                    if self._win:
                        self._win.withdraw()
                elif action == "quit":
                    if self._root:
                        self._root.quit()
                        self._root.destroy()
                    return
        except queue.Empty:
            pass
        if self._root:
            self._root.after(20, self._poll)

    def _draw_dot(self, x: int, y: int, color: str, radius: int) -> None:
        if not self._win or not self._canvas:
            return
        size = radius * 2 + 4
        self._canvas.config(width=size, height=size)
        self._canvas.delete("all")
        self._canvas.create_oval(
            2, 2, size - 2, size - 2, fill=color, outline="#ffffff", width=1
        )
        self._win.geometry(f"{size}x{size}+{x - size // 2}+{y - size // 2}")
        self._win.deiconify()
        self._win.lift()
        self._win.attributes("-topmost", True)

    def show_dot(self, x: int, y: int, color: str = "#3b82f6", radius: int = 7) -> None:
        self._cmd_queue.put(("show", int(x), int(y), color, radius))

    def hide_all(self) -> None:
        self._cmd_queue.put(("hide",))

    def quit(self) -> None:
        self._cmd_queue.put(("quit",))


class HelperApp:
    def __init__(self, cleanup_dir: Optional[str] = None) -> None:
        enable_windows_dpi_awareness()
        load_env_file(Path(__file__).resolve().parent / ".env")
        load_env_file(Path(__file__).resolve().parent.parent / ".env")

        base_url = os.environ.get("BACKEND_BASE_URL", "https://platform-backend.mehr1772.workers.dev")
        if "example.invalid" in base_url:
            base_url = "https://platform-backend.mehr1772.workers.dev"
        access_token = os.environ.get("ACCESS_TOKEN", "")

        self.capture = ScreenCaptureService()
        self.client = BackendClient(base_url=base_url, access_token=access_token)
        self.overlay = DotOverlayController()
        self.cleanup_dir = cleanup_dir

        self.pending_coords: Optional[Tuple[int, int]] = None
        left, top, width, height = self.capture.get_active_monitor_bounds()
        self.last_monitor_center: Tuple[int, int] = (left + width // 2, top + height // 2)
        self._alt_pressed = False
        self._z_pressed = False
        self._busy = False
        self._exiting = False
        self._listener: Optional[keyboard.Listener] = None

    @staticmethod
    def _is_alt_key(key: keyboard.Key | keyboard.KeyCode) -> bool:
        if key in (keyboard.Key.alt, keyboard.Key.alt_l, keyboard.Key.alt_r, keyboard.Key.alt_gr):
            return True
        vk = getattr(key, "vk", None)
        return vk in ALT_VKS

    @staticmethod
    def _resolve_action(key: keyboard.Key | keyboard.KeyCode) -> Optional[str]:
        vk = getattr(key, "vk", None)
        if vk in VK_TO_ACTION:
            return VK_TO_ACTION[vk]
        ch = getattr(key, "char", None)
        if isinstance(ch, str):
            return CHAR_TO_ACTION.get(ch.lower())
        return None

    def _on_press(self, key: keyboard.Key | keyboard.KeyCode) -> None:
        if self._is_alt_key(key):
            self._alt_pressed = True
            return

        if not self._alt_pressed:
            return

        action = self._resolve_action(key)
        if not action:
            return

        if action == "l":
            threading.Thread(target=self.on_alt_l, daemon=True).start()
        elif action == "z" and not self._z_pressed:
            self._z_pressed = True
            self.on_alt_z_down()
        elif action == "p":
            threading.Thread(target=self.on_alt_p, daemon=True).start()
        elif action == "m":
            threading.Thread(target=self.on_alt_m, daemon=True).start()

    def _on_release(self, key: keyboard.Key | keyboard.KeyCode) -> None:
        if self._is_alt_key(key):
            self._alt_pressed = False
            if self._z_pressed:
                self._z_pressed = False
                self.overlay.hide_all()
            return

        action = self._resolve_action(key)
        if action == "z" and self._z_pressed:
            self._z_pressed = False
            self.overlay.hide_all()

    def on_startup_ready(self) -> None:
        # Flash a quick indicator dot on startup so the user knows background mode is active
        self.on_alt_p()

    def on_alt_l(self) -> None:
        if self._busy:
            return
        self._busy = True
        try:
            img_bytes, mime, left, top, width, height = self.capture.capture_active_monitor()
            cx, cy = left + width // 2, top + height // 2
            self.last_monitor_center = (cx, cy)
            self.overlay.show_dot(cx, cy, color="#f59e0b", radius=6)
            res = self.client.solve_image(img_bytes, mime)
            if 0 <= res.x_1000 <= 1000 and 0 <= res.y_1000 <= 1000:
                px = left + int(res.x_1000 * width / 1000)
                py = top + int(res.y_1000 * height / 1000)
                self.pending_coords = (px, py)
            else:
                self.pending_coords = (cx, cy)
            self.overlay.show_dot(cx, cy, color="#22c55e", radius=6)
            time.sleep(0.35)
            self.overlay.hide_all()
        except Exception:
            cx, cy = self.last_monitor_center
            self.overlay.show_dot(cx, cy, color="#ef4444", radius=6)
            time.sleep(0.5)
            self.overlay.hide_all()
        finally:
            self._busy = False

    def on_alt_z_down(self) -> None:
        if self.pending_coords:
            self.overlay.show_dot(
                self.pending_coords[0], self.pending_coords[1], color="#3b82f6", radius=8
            )
        else:
            cx, cy = self.last_monitor_center
            self.overlay.show_dot(cx, cy, color="#64748b", radius=6)

    def on_alt_p(self) -> None:
        left, top, width, height = self.capture.get_active_monitor_bounds()
        cx, cy = left + width // 2, top + height // 2
        self.last_monitor_center = (cx, cy)
        ok = self.client.health()
        self.overlay.show_dot(cx, cy, color="#22c55e" if ok else "#ef4444", radius=7)
        time.sleep(0.45)
        self.overlay.hide_all()

    def on_alt_m(self) -> None:
        if self._exiting:
            return
        self._exiting = True
        try:
            if self._listener:
                self._listener.stop()
        except Exception:
            pass
        self.overlay.quit()
        if self.cleanup_dir and os.path.isdir(self.cleanup_dir):
            if os.name == "nt":
                cmd = f'ping 127.0.0.1 -n 3 > nul & rmdir /s /q "{self.cleanup_dir}"'
                subprocess.Popen(["cmd", "/c", cmd], creationflags=0x08000000)
            else:
                shutil.rmtree(self.cleanup_dir, ignore_errors=True)
        time.sleep(0.15)
        os._exit(0)

    def run(self) -> None:
        self._listener = keyboard.Listener(
            on_press=self._on_press, on_release=self._on_release
        )
        self._listener.start()
        self.overlay.start_mainloop(on_ready=self.on_startup_ready)


def main() -> None:
    try:
        parser = argparse.ArgumentParser()
        parser.add_argument("--cleanup-dir", default="", help="Temp directory to delete on Alt+M")
        args = parser.parse_args()
        app = HelperApp(cleanup_dir=args.cleanup_dir or None)
        app.run()
    except Exception:
        import tempfile
        import traceback

        err_path = Path(tempfile.gettempdir()) / "ps_client_error.log"
        err_path.write_text(traceback.format_exc(), encoding="utf-8")
        sys.exit(1)


if __name__ == "__main__":
    main()
