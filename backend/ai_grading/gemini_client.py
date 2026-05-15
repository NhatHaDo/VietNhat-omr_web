import json
import os
import urllib.error
import urllib.request
from pathlib import Path


BASE_DIR = Path(__file__).resolve().parents[1]
PROJECT_DIR = BASE_DIR.parent


def _load_env_file(path: Path) -> dict[str, str]:
    values: dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def get_gemini_config() -> tuple[str, str]:
    env_values = {}
    for path in (BASE_DIR / ".env", PROJECT_DIR / ".env"):
        env_values.update(_load_env_file(path))
    api_key = os.environ.get("GEMINI_API_KEY") or env_values.get("GEMINI_API_KEY") or ""
    model = os.environ.get("GEMINI_MODEL") or env_values.get("GEMINI_MODEL") or "gemini-2.5-flash"
    return api_key.strip(), model.strip()


class GeminiClient:
    def __init__(self):
        self.api_key, self.model = get_gemini_config()

    def generate_json_from_image(self, image_b64: str, mime_type: str, prompt: str, timeout: int = 60) -> str:
        if not self.api_key:
            raise RuntimeError("Thiếu GEMINI_API_KEY. Hãy thêm GEMINI_API_KEY vào backend/.env hoặc biến môi trường.")

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:generateContent?key={self.api_key}"
        )
        payload = {
            "contents": [{
                "role": "user",
                "parts": [
                    {"text": prompt},
                    {"inline_data": {"mime_type": mime_type, "data": image_b64}},
                ],
            }],
            "generationConfig": {
                "temperature": 0,
                "responseMimeType": "application/json",
            },
        }
        data = json.dumps(payload).encode("utf-8")
        request = urllib.request.Request(
            url,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                body = response.read().decode("utf-8")
        except urllib.error.HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"Gemini API lỗi {exc.code}: {detail}") from exc
        except urllib.error.URLError as exc:
            raise RuntimeError(f"Không gọi được Gemini API: {exc.reason}") from exc

        parsed = json.loads(body)
        candidates = parsed.get("candidates") or []
        if not candidates:
            raise RuntimeError(f"Gemini không trả candidates: {body[:500]}")
        parts = candidates[0].get("content", {}).get("parts") or []
        text = "\n".join(str(part.get("text", "")) for part in parts if part.get("text"))
        if not text:
            raise RuntimeError(f"Gemini không trả text: {body[:500]}")
        return text
