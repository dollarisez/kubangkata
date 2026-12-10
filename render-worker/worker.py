import json
import math
import os
import subprocess
import tempfile
import time
import traceback
from functools import lru_cache
from pathlib import Path
from urllib.parse import quote

import requests
from PIL import Image, ImageDraw, ImageFont
from faster_whisper import WhisperModel

SUPABASE_URL = os.environ["SUPABASE_URL"].rstrip("/")
SERVICE_KEY = os.getenv("SUPABASE_SECRET_KEY") or os.getenv("SUPABASE_SERVICE_ROLE_KEY")
if not SERVICE_KEY:
    raise RuntimeError("Set SUPABASE_SECRET_KEY (preferred) or SUPABASE_SERVICE_ROLE_KEY.")
POLL_SECONDS = int(os.getenv("POLL_SECONDS", "5"))
CROSSFADE_SECONDS = float(os.getenv("CROSSFADE_SECONDS", "0.45"))
FONT_PATH = os.getenv("FONT_PATH", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
WIDTH, HEIGHT, FPS = 1920, 1080, 30
HEADERS = {"apikey": SERVICE_KEY, "Content-Type": "application/json"}
# New sb_secret keys are opaque API keys, not JWTs: send them only as apikey.
# Legacy service_role keys are JWTs and remain valid during the migration period.
if not SERVICE_KEY.startswith("sb_secret_"):
    HEADERS["Authorization"] = f"Bearer {SERVICE_KEY}"
HTTP = requests.Session()


def api(method, path, **kwargs):
    headers = kwargs.pop("headers", HEADERS)
    response = HTTP.request(method, f"{SUPABASE_URL}{path}", headers=headers, timeout=180, **kwargs)
    if not response.ok:
        raise RuntimeError(f"Supabase {method} {path} failed ({response.status_code}): {response.text[:1200]}")
    if response.content and "application/json" in response.headers.get("content-type", ""):
        return response.json()
    return response.content


def db_rows(table, **params):
    return api("GET", f"/rest/v1/{table}", params=params)


def db_patch(table, filters, values):
    params = {key: f"eq.{value}" for key, value in filters.items()}
    return api("PATCH", f"/rest/v1/{table}", params=params, json=values, headers={**HEADERS, "Prefer": "return=minimal"})


def storage_download(bucket, object_path, destination):
    encoded = quote(object_path, safe="/")
    response = HTTP.get(
        f"{SUPABASE_URL}/storage/v1/object/{bucket}/{encoded}",
        headers=HEADERS,
        timeout=300,
        stream=True,
    )
    if not response.ok:
        raise RuntimeError(f"Gagal mengunduh {bucket}/{object_path}: {response.status_code} {response.text[:500]}")
    with open(destination, "wb") as output:
        for chunk in response.iter_content(1024 * 1024):
            if chunk:
                output.write(chunk)


def storage_upload(bucket, object_path, source):
    """Upload large rendered files to Supabase Storage using TUS resumable chunks."""
    import base64
    from urllib.parse import urljoin, urlparse

    project_host = urlparse(SUPABASE_URL).hostname
    project_ref = project_host.split(".")[0]
    endpoint = f"https://{project_ref}.storage.supabase.co/storage/v1/upload/resumable"
    file_size = os.path.getsize(source)

    def metadata_value(value):
        return base64.b64encode(value.encode("utf-8")).decode("ascii")

    metadata = ",".join([
        f"bucketName {metadata_value(bucket)}",
        f"objectName {metadata_value(object_path)}",
        f"contentType {metadata_value('video/mp4')}",
        f"cacheControl {metadata_value('3600')}",
    ])
    tus_headers = {
        **HEADERS,
        "Tus-Resumable": "1.0.0",
        "Upload-Length": str(file_size),
        "Upload-Metadata": metadata,
        "x-upsert": "true",
        # HEADERS defaults to application/json for REST calls; TUS creation
        # requests must use the TUS binary content type instead.
        "Content-Type": "application/offset+octet-stream",
    }
    response = HTTP.post(endpoint, headers=tus_headers, data=b"", timeout=120)
    if response.status_code not in (201,):
        raise RuntimeError(
            f"Gagal memulai TUS upload: {response.status_code} {response.text[:1000]}"
        )

    upload_url = urljoin(endpoint, response.headers.get("Location", ""))
    if not response.headers.get("Location"):
        raise RuntimeError("Supabase TUS tidak mengembalikan URL upload.")

    chunk_size = 6 * 1024 * 1024
    offset = 0
    with open(source, "rb") as file_obj:
        while offset < file_size:
            chunk = file_obj.read(min(chunk_size, file_size - offset))
            if not chunk:
                break
            headers = {
                **HEADERS,
                "Tus-Resumable": "1.0.0",
                "Upload-Offset": str(offset),
                "Content-Type": "application/offset+octet-stream",
            }
            response = HTTP.patch(
                upload_url,
                headers=headers,
                data=chunk,
                timeout=300,
            )
            if response.status_code != 204:
                raise RuntimeError(
                    f"Gagal mengunggah potongan MP4 pada byte {offset}: "
                    f"{response.status_code} {response.text[:1000]}"
                )
            try:
                offset = int(response.headers.get("Upload-Offset", offset + len(chunk)))
            except (TypeError, ValueError):
                offset += len(chunk)

    if offset != file_size:
        raise RuntimeError(
            f"Upload MP4 belum lengkap: {offset} dari {file_size} byte."
        )
    print(
        f"[UPLOAD] TUS selesai: {object_path} "
        f"({file_size / (1024 * 1024):.1f} MB)",
        flush=True,
    )


def storage_upload_image(bucket, object_path, source):
    encoded = quote(object_path, safe="/")
    with open(source, "rb") as image_file:
        response = HTTP.post(
            f"{SUPABASE_URL}/storage/v1/object/{bucket}/{encoded}",
            headers={**HEADERS, "Content-Type": "image/jpeg", "x-upsert": "true"},
            data=image_file,
            timeout=180,
        )
    if not response.ok:
        raise RuntimeError(f"Gagal mengunggah referensi thumbnail: {response.status_code} {response.text[:800]}")


def probe_duration(path):
    raw = subprocess.check_output([
        "ffprobe", "-v", "error", "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1", path
    ], text=True).strip()
    duration = float(raw)
    if not math.isfinite(duration) or duration <= 0:
        raise RuntimeError("Durasi media tidak valid.")
    return duration


def wrap_text(text, font, max_width, draw):
    words = text.split()
    lines, current = [], ""
    for word in words:
        candidate = f"{current} {word}".strip()
        if current and draw.textbbox((0, 0), candidate, font=font)[2] > max_width:
            lines.append(current)
            current = word
        else:
            current = candidate
    if current:
        lines.append(current)
    return lines


@lru_cache(maxsize=1)
def load_channel_logo():
    """Load and scale the transparent channel logo once per worker process."""
    logo_path = Path(__file__).resolve().parent / "assets" / "kubangkata-logo.png"
    if not logo_path.is_file():
        raise RuntimeError(f"Logo KUBANGKATA tidak ditemukan: {logo_path}")
    with Image.open(logo_path) as source:
        logo = source.convert("RGBA")
    max_width, max_height = 440, 160
    scale = min(max_width / logo.width, max_height / logo.height, 1.0)
    target_size = (max(1, round(logo.width * scale)), max(1, round(logo.height * scale)))
    return logo.resize(target_size, Image.Resampling.LANCZOS)


def draw_channel_logo(frame):
    """Composite the supplied transparent PNG logo at the bottom-center of each frame."""
    logo = load_channel_logo()
    x = (WIDTH - logo.width) // 2
    y = HEIGHT - logo.height - 72
    frame.alpha_composite(logo, (x, y))




def make_typewriter_sequence(text, speed_ms, duration, folder, project):
    font_size = max(56, min(128, round(int(project.get('text_size') or 72) * 1.3)))
    text_color = project.get('text_color') or 'cyan'
    text_fill = {'cyan': (76, 225, 240, 255), 'white': (255, 255, 255, 255), 'gold': (255, 190, 35, 255)}.get(text_color, (76, 225, 240, 255))
    text_y = {'upper': 0.34, 'center': 0.50, 'lower': 0.66}.get(project.get('text_position') or 'center', 0.50)
    probe = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
    draw = ImageDraw.Draw(probe)
    max_text_width = int(WIDTH * 0.88)
    while font_size > 34:
        font = ImageFont.truetype(FONT_PATH, font_size)
        lines = wrap_text(text, font, max_text_width, draw)
        line_height = int(font_size * 1.32)
        if len(lines) <= 5 and len(lines) * line_height <= int(HEIGHT * 0.52):
            break
        font_size -= 2
    chars_per_stage = len(text)
    typing_duration = chars_per_stage * speed_ms / 1000.0
    stage_duration = speed_ms / 1000.0
    list_path = folder / "typewriter.txt"
    with open(list_path, "w", encoding="utf-8") as listing:
        for count in range(chars_per_stage + 1):
            visible = text[:count]
            stage_lines = wrap_text(visible, font, max_text_width, draw) if visible.strip() else []
            image = Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))
            painter = ImageDraw.Draw(image)
            line_height = int(font_size * 1.32)
            total_height = max(line_height, len(stage_lines) * line_height)
            y = int(HEIGHT * text_y - total_height / 2)
            for line in stage_lines:
                bounds = painter.textbbox((0, 0), line, font=font)
                x = (WIDTH - (bounds[2] - bounds[0])) // 2
                painter.text((x + 4, y + 6), line, font=font, fill=(0, 0, 0, 190), stroke_width=13, stroke_fill=(0, 0, 0, 170))
                painter.text((x, y), line, font=font, fill=text_fill, stroke_width=10, stroke_fill=(4, 22, 31, 255))
                painter.text((x, y), line, font=font, fill=text_fill, stroke_width=2, stroke_fill=(16, 89, 111, 255))
                y += line_height
            draw_channel_logo(image)
            image_path = folder / f"stage_{count:04d}.png"
            image.save(image_path, optimize=True)
            listing.write(f"file '{image_path.as_posix()}'\n")
            if count < chars_per_stage:
                listing.write(f"duration {stage_duration:.6f}\n")
        final_path = folder / f"stage_{chars_per_stage:04d}.png"
        hold = max(0.1, duration - typing_duration)
        listing.write(f"file '{final_path.as_posix()}'\n")
        listing.write(f"duration {hold:.6f}\n")
        listing.write(f"file '{final_path.as_posix()}'\n")
    return list_path



def make_subtitle_srt(music_path, duration, project, folder):
    """Reuse saved subtitle cues or transcribe Indonesian vocals on the first render."""
    settings = project.get("project_settings") or {}
    saved_cues = settings.get("subtitle_cues")
    entries = []

    if isinstance(saved_cues, list) and saved_cues:
        for cue in saved_cues:
            if not isinstance(cue, dict):
                continue
            try:
                start = max(0.0, float(cue.get("start", 0)))
                end = min(float(duration), float(cue.get("end", 0)))
            except (TypeError, ValueError):
                continue
            text = str(cue.get("text") or "").strip()
            if end > start and text:
                entries.append((start, end, text))
        print(f"[SUBTITLE] Memakai {len(entries)} baris subtitle yang sudah diedit/disimpan.", flush=True)
    else:
        # VAD is disabled because it can classify sustained or instrumental-backed
        # singing as silence and drop Indonesian lyric phrases.
        model_name = os.getenv("WHISPER_MODEL", "small")
        model = WhisperModel(model_name, device="cpu", compute_type="int8")
        segments, _info = model.transcribe(
            str(music_path),
            language="id",
            task="transcribe",
            vad_filter=False,
            word_timestamps=False,
            beam_size=5,
            best_of=5,
            temperature=0,
            condition_on_previous_text=False,
            no_speech_threshold=0.8,
        )
        corrections = settings.get("subtitle_corrections") or {}
        import re

        def replace_word(match):
            token = match.group(0)
            replacement = corrections.get(token.casefold())
            if replacement and token[:1].isupper():
                replacement = replacement[:1].upper() + replacement[1:]
            return replacement or token

        for segment in segments:
            start = max(0.0, float(segment.start))
            end = min(float(duration), float(segment.end))
            text = str(segment.text or "").strip()
            if end <= start or not text:
                continue
            text = re.sub(r"[\w'-]+", replace_word, text, flags=re.UNICODE)
            entries.append((start, end, text))
        print(f"[SUBTITLE] model={model_name} menghasilkan {len(entries)} segmen subtitle.", flush=True)

    def stamp(seconds):
        milliseconds = max(0, round(float(seconds) * 1000))
        hours, remainder = divmod(milliseconds, 3600000)
        minutes, remainder = divmod(remainder, 60000)
        seconds_part, millis = divmod(remainder, 1000)
        return f"{hours:02d}:{minutes:02d}:{seconds_part:02d},{millis:03d}"

    srt_path = folder / "subtitles.srt"
    with srt_path.open("w", encoding="utf-8") as handle:
        for index, (start, end, text) in enumerate(entries, start=1):
            handle.write(f"{index}\n{stamp(start)} --> {stamp(end)}\n{text}\n\n")
    return (srt_path if entries else None), [
        {"start": round(start, 3), "end": round(end, 3), "text": text}
        for start, end, text in entries
    ]



def analyze_and_match_scenes(video_paths, lyric_cues, duration):
    """Use sampled frames to describe uploaded clips and map each lyric cue to a scene."""
    import base64

    api_key = os.getenv("OPENAI_API_KEY")
    if not api_key:
        raise RuntimeError("AI pencocokan aktif, tetapi OPENAI_API_KEY belum ditambahkan di GitHub Actions Secrets.")
    if not lyric_cues:
        raise RuntimeError("AI pencocokan membutuhkan subtitle/lirik. Belum ada baris lirik yang terbaca.")

    def ask(messages, max_tokens):
        response = HTTP.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": "Bearer " + api_key, "Content-Type": "application/json"},
            json={"model": os.getenv("SCENE_MATCH_MODEL", "gpt-4o-mini"),
                  "temperature": 0.1, "response_format": {"type": "json_object"},
                  "max_tokens": max_tokens, "messages": messages},
            timeout=240,
        )
        if not response.ok:
            raise RuntimeError("OpenAI gagal (" + str(response.status_code) + "): " + response.text[:1000])
        try:
            return json.loads(response.json()["choices"][0]["message"]["content"])
        except (KeyError, TypeError, json.JSONDecodeError) as error:
            raise RuntimeError("AI mengembalikan format hasil yang tidak valid.") from error

    descriptions = []
    for batch_start in range(0, len(video_paths), 5):
        content = [{"type": "text", "text":
            "Analisis sampel frame tiap video. Jelaskan aksi, objek, tempat, dan suasana yang benar-benar terlihat. "
            "Jangan menebak. Balas JSON valid dengan bentuk: {\"clips\":[{\"id\":0,\"description\":\"deskripsi\"}]} dalam bahasa Indonesia."}]
        batch = video_paths[batch_start:batch_start + 5]
        for local_index, path in enumerate(batch):
            clip_id = batch_start + local_index
            clip_duration = probe_duration(path)
            content.append({"type": "text", "text": "ID klip " + str(clip_id) + ". Tiga frame sampel:"})
            for fraction in (0.2, 0.5, 0.8):
                timestamp = min(max(0.05, clip_duration * fraction), max(0.05, clip_duration - 0.05))
                frame_path = path.parent / ("scene-" + str(clip_id) + "-" + str(int(fraction * 100)) + ".jpg")
                subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                    "-ss", str(timestamp), "-i", str(path), "-frames:v", "1",
                    "-vf", "scale=512:288:force_original_aspect_ratio=decrease", "-q:v", "6",
                    str(frame_path)], check=True, timeout=60)
                with open(frame_path, "rb") as frame:
                    encoded = base64.b64encode(frame.read()).decode("ascii")
                content.append({"type": "image_url", "image_url":
                    {"url": "data:image/jpeg;base64," + encoded, "detail": "low"}})
        result = ask([{"role": "user", "content": content}], 1800)
        rows = result.get("clips", [])
        for row in rows:
            try:
                clip_id = int(row["id"])
                description = str(row["description"]).strip()
                if batch_start <= clip_id < batch_start + len(batch) and description:
                    descriptions.append({"id": clip_id, "description": description})
            except (KeyError, TypeError, ValueError):
                continue

    descriptions.sort(key=lambda item: item["id"])
    if len(descriptions) != len(video_paths):
        raise RuntimeError("AI belum berhasil menganalisis semua video. Render dihentikan.")
    cue_payload = [{"id": i, "start": round(float(c["start"]), 2),
                    "end": round(float(c["end"]), 2), "lyric": c["text"]}
                   for i, c in enumerate(lyric_cues)]
    prompt = (
        "Cocokkan setiap lirik dengan satu klip yang paling menggambarkan makna/tindakan lirik. "
        "Prioritaskan aksi yang tampak, lalu suasana/konteks. Klip boleh dipakai ulang jika paling cocok. "
        "Jangan memilih berdasarkan urutan atau acak. Balas JSON valid dengan bentuk {\"matches\":[{\"cue_id\":0,\"clip_id\":0}]}.\\n"
        + "Katalog: " + json.dumps(descriptions, ensure_ascii=False)
        + "\\nLirik: " + json.dumps(cue_payload, ensure_ascii=False)
    )
    result = ask([{"role": "user", "content": prompt}], min(6000, max(1200, len(cue_payload) * 35)))
    selected = {}
    for item in result.get("matches", []):
        try:
            cue_id, clip_id = int(item["cue_id"]), int(item["clip_id"])
            if 0 <= cue_id < len(lyric_cues) and 0 <= clip_id < len(video_paths):
                selected[cue_id] = clip_id
        except (KeyError, TypeError, ValueError):
            continue
    # Repair incomplete AI responses instead of failing the entire render.
    missing_ids = [i for i in range(len(lyric_cues)) if i not in selected]
    if missing_ids:
        missing_payload = [cue_payload[i] for i in missing_ids]
        repair_prompt = (
            "Lengkapi pencocokan untuk SEMUA lirik berikut. Untuk setiap cue_id wajib pilih tepat satu "
            "clip_id yang valid dari katalog. Pilih adegan dengan makna/aksi paling dekat; bila tidak ada "
            "yang persis, pilih konteks visual terdekat. Klip boleh dipakai berulang. Jangan menghilangkan "
            "cue apa pun. Balas JSON {\\"matches\\":[{\\"cue_id\\":0,\\"clip_id\\":0}]}.\\n"
            + "Katalog: " + json.dumps(descriptions, ensure_ascii=False)
            + "\\nLirik yang belum cocok: " + json.dumps(missing_payload, ensure_ascii=False)
        )
        try:
            repaired = ask([{"role": "user", "content": repair_prompt}],
                           min(4000, max(1000, len(missing_ids) * 35)))
            for item in repaired.get("matches", []):
                cue_id, clip_id = int(item["cue_id"]), int(item["clip_id"])
                if cue_id in missing_ids and 0 <= clip_id < len(video_paths):
                    selected[cue_id] = clip_id
        except Exception as error:
            print("[SCENE AI] Perbaikan hasil AI gagal: " + str(error), flush=True)

    # Last-resort semantic fallback: score clip descriptions against lyric words.
    # This guarantees a complete timeline even if the model omits some IDs again.
    if len(selected) != len(lyric_cues):
        import re
        stopwords = {"yang", "dan", "atau", "aku", "kamu", "dia", "ini", "itu",
                     "tak", "tidak", "bukan", "ada", "dengan", "untuk", "dari",
                     "ke", "di", "ku", "mu", "lah", "pun", "akan", "telah"}
        clip_terms = {}
        for clip in descriptions:
            words = set(re.findall(r"[a-zA-ZÀ-ÿ0-9]+", clip["description"].lower()))
            clip_terms[clip["id"]] = words - stopwords
        for cue_id in range(len(lyric_cues)):
            if cue_id in selected:
                continue
            words = set(re.findall(r"[a-zA-ZÀ-ÿ0-9]+",
                                   str(lyric_cues[cue_id].get("text", "")).lower())) - stopwords
            ranked = sorted(
                range(len(video_paths)),
                key=lambda clip_id: (len(words & clip_terms.get(clip_id, set())),
                                     -abs(clip_id - (selected.get(cue_id - 1, 0)))),
                reverse=True,
            )
            selected[cue_id] = ranked[0] if ranked else 0
            print("[SCENE AI] Cue " + str(cue_id) +
                  " memakai fallback adegan terdekat: klip " + str(selected[cue_id]), flush=True)

    ordered = sorted(enumerate(lyric_cues), key=lambda item: float(item[1]["start"]))
    chosen_paths, chosen_durations = [], []
    for position, (cue_id, cue) in enumerate(ordered):
        start = max(0.0, min(float(duration), float(cue["start"])))
        end = float(ordered[position + 1][1]["start"]) if position + 1 < len(ordered) else duration
        end = max(start, min(float(duration), end))
        if position == 0 and start > 0:
            chosen_paths.append(video_paths[selected[cue_id]])
            chosen_durations.append(start)
        if end - start > 0.02:
            chosen_paths.append(video_paths[selected[cue_id]])
            chosen_durations.append(end - start)
    if not chosen_paths:
        raise RuntimeError("Timeline adegan dari lirik kosong.")
    chosen_durations[-1] += max(0.0, duration - sum(chosen_durations))
    print("[SCENE AI] " + str(len(lyric_cues)) + " baris lirik dicocokkan ke " +
          str(len(set(selected.values()))) + " video unik.", flush=True)
    return chosen_paths, chosen_durations

def render_video(project, music_asset, background_asset, music_path, background_path, output_path, workdir, job_id, background_paths=None, background_durations=None):
    duration = probe_duration(music_path)
    settings = project.get("project_settings") or {}
    mode = settings.get("background_mode") or "loop"
    subtitle_srt, subtitle_cues = make_subtitle_srt(music_path, duration, project, workdir)
    ai_scene_match = mode == "sequence" and settings.get("ai_scene_match") is True

    if ai_scene_match:
        source_paths = list(background_paths or [])
        if not source_paths:
            raise RuntimeError("Tidak ada video latar untuk dianalisis AI.")
        paths, segment_durations = analyze_and_match_scenes(source_paths, subtitle_cues, duration)
        segments = len(paths)
        crossfades = [0.0] * max(0, segments - 1)
    elif mode == "sequence":
        paths = list(background_paths or [background_path])
        clip_durations = list(background_durations or [probe_duration(path) for path in paths])
        if not paths or len(paths) != len(clip_durations):
            raise RuntimeError("Daftar video latar berurutan tidak lengkap.")
        requested_fade = max(0.0, min(1.0, float(settings.get("crossfade_seconds") or 0.5)))
        fades = [min(requested_fade, clip_durations[index - 1] / 5, clip_durations[index] / 5) for index in range(1, len(paths))]
        effective_duration = sum(clip_durations) - sum(fades)
        if effective_duration + 0.05 < duration:
            raise RuntimeError(
                f"Durasi video berurutan hanya {effective_duration:.2f} detik, "
                f"sedangkan musik {duration:.2f} detik. Tambahkan video latar."
            )
        segments = len(paths)
        segment_durations = clip_durations
        crossfades = fades
    else:
        clip_duration = probe_duration(background_path)
        if not 6.5 <= clip_duration <= 9.0:
            raise RuntimeError(f"Durasi video latar mode loop {clip_duration:.1f} detik harus 6,5–9 detik.")
        crossfade = min(CROSSFADE_SECONDS, clip_duration / 5)
        step = clip_duration - crossfade
        segments = max(1, math.ceil(max(0, duration - clip_duration) / step) + 1)
        paths = [background_path] * segments
        segment_durations = [clip_duration] * segments
        crossfades = [crossfade] * max(0, segments - 1)

    speed = int(project.get("typing_speed_ms") or 55)
    quote = project["quote_text"].strip()
    if quote:
        speed = min(speed, max(18, int(duration * 1000 / len(quote))))

    overlay_list = make_typewriter_sequence(quote, speed, duration, workdir, project)

    command = ["ffmpeg", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", "-y"]
    for path in paths:
        if ai_scene_match:
            command += ["-stream_loop", "-1"]
        command += ["-i", str(path)]
    music_index = segments
    overlay_index = segments + 1
    command += ["-i", str(music_path), "-f", "concat", "-safe", "0", "-i", str(overlay_list)]

    filters = []
    for index, clip_duration in enumerate(segment_durations):
        filters.append(
            f"[{index}:v]trim=duration={clip_duration:.4f},settb=AVTB,setpts=PTS-STARTPTS,"
            f"scale={WIDTH}:{HEIGHT}:force_original_aspect_ratio=increase,"
            f"crop={WIDTH}:{HEIGHT},fps={FPS},format=yuv420p[v{index}]"
        )
    previous = "v0"
    elapsed = segment_durations[0]
    if ai_scene_match:
        concat_inputs = "".join(f"[v{index}]" for index in range(segments))
        filters.append(f"{concat_inputs}concat=n={segments}:v=1:a=0[scene_sequence]")
        previous = "scene_sequence"
    else:
        for index in range(1, segments):
            output_label = f"x{index}"
            fade = crossfades[index - 1]
            offset = elapsed - sum(crossfades[:index])
            filters.append(
                f"[{previous}][v{index}]xfade=transition=fade:duration={fade:.4f}:offset={offset:.4f}[{output_label}]"
            )
            previous = output_label
            elapsed += segment_durations[index]
    if subtitle_srt:
        subtitle_path = str(subtitle_srt).replace("\\", "/").replace(":", "\\:")
        filters.append(f"[{previous}]tpad=stop_mode=clone:stop_duration={duration:.3f},trim=duration={duration:.3f},setpts=PTS-STARTPTS,subtitles='{subtitle_path}':force_style='FontName=DejaVu Sans,FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H80000000,BorderStyle=3,Outline=1,Shadow=0,Alignment=2,MarginV=58'[background]")
    else:
        filters.append(f"[{previous}]tpad=stop_mode=clone:stop_duration={duration:.3f},trim=duration={duration:.3f},setpts=PTS-STARTPTS[background]")
    filters.append(
        f"[{overlay_index}:v]fps={FPS},format=rgba,"
        f"tpad=stop_mode=clone:stop_duration={duration:.3f}[typing]"
    )
    filters.append("[background][typing]overlay=shortest=0:format=auto,format=yuv420p[vout]")

    # Keep the rendered MP4 safely below Supabase Free's 50 MB global limit.
    # Allocate 44,000,000 bytes to the complete MP4, reserve 3% for container
    # overhead, and calculate the video bitrate from the actual music duration.
    target_size_bytes = 44_000_000
    audio_bitrate = 128_000
    total_bitrate = (target_size_bytes * 8 / duration) * 0.97
    video_bitrate = max(250_000, min(1_800_000, int(total_bitrate - audio_bitrate)))
    max_video_bitrate = int(video_bitrate * 1.15)
    print(
        f"[ENCODE] 1080p H.264; target <=44 MB; "
        f"video={video_bitrate // 1000} kbps audio={audio_bitrate // 1000} kbps "
        f"duration={duration:.1f}s",
        flush=True,
    )

    command += [
        "-filter_complex", ";".join(filters),
        "-map", "[vout]", "-map", f"{music_index}:a:0",
        "-t", f"{duration:.3f}",
        "-c:v", "libx264", "-preset", "veryfast",
        "-b:v", str(video_bitrate), "-maxrate", str(max_video_bitrate),
        "-bufsize", str(max_video_bitrate * 2),
        "-pix_fmt", "yuv420p", "-r", str(FPS),
        "-c:a", "aac", "-b:a", str(audio_bitrate), "-movflags", "+faststart",
        output_path,
    ]
    process = subprocess.Popen(command, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, bufsize=1)
    last_progress_update = 0.0
    for line in process.stdout:
        if line.startswith("out_time_ms="):
            try:
                rendered_seconds = int(line.split("=", 1)[1].strip()) / 1_000_000
                progress = 15 + min(75, int(rendered_seconds / duration * 75))
                now = time.time()
                if now - last_progress_update >= 2:
                    db_patch("render_jobs", {"id": job_id}, {"progress": progress})
                    last_progress_update = now
            except (ValueError, ZeroDivisionError):
                pass
    stderr = process.stderr.read()
    return_code = process.wait(timeout=1800)
    if return_code != 0:
        raise RuntimeError(f"FFmpeg gagal (kode {return_code}): {stderr[-2500:]}")
    return duration, subtitle_cues

def process_job(job):
    job_id, project_id = job["job_id"], job["project_id"]
    project_rows = db_rows("video_projects", id=f"eq.{project_id}", select="*")
    if not project_rows:
        raise RuntimeError("Proyek video tidak ditemukan.")
    project = project_rows[0]
    music_rows = db_rows("media_assets", id=f"eq.{project['music_asset_id']}", select="*")
    if not music_rows:
        raise RuntimeError("File musik proyek tidak ditemukan.")
    music_asset = music_rows[0]
    settings = project.get("project_settings") or {}
    background_paths = []
    background_durations = []
    background_assets = []

    if settings.get("background_mode") == "sequence":
        sequence = sorted(settings.get("background_sequence") or [], key=lambda item: int(item.get("order", 0)))
        if not sequence:
            raise RuntimeError("Daftar video latar sequence kosong.")
        for index, item in enumerate(sequence):
            asset_id = item.get("asset_id")
            rows = db_rows("media_assets", id=f"eq.{asset_id}", select="*")
            if not rows:
                raise RuntimeError(f"Video latar urutan {index + 1} tidak ditemukan.")
            asset = rows[0]
            background_assets.append(asset)
            background_durations.append(float(item.get("duration_seconds") or asset.get("duration_seconds") or 0))
    else:
        video_rows = db_rows("media_assets", id=f"eq.{project['background_asset_id']}", select="*")
        if not video_rows:
            raise RuntimeError("File video latar proyek tidak ditemukan.")
        background_assets = [video_rows[0]]

    with tempfile.TemporaryDirectory(prefix=f"kubangkata-{job_id}-") as temp:
        folder = Path(temp)
        music_path = folder / "music.mp3"
        output_path = folder / "final.mp4"
        storage_download(music_asset["storage_bucket"], music_asset["storage_path"], music_path)
        db_patch("render_jobs", {"id": job_id}, {"progress": 8})
        for index, asset in enumerate(background_assets):
            background_path = folder / f"background-{index:03d}.mp4"
            storage_download(asset["storage_bucket"], asset["storage_path"], background_path)
            background_paths.append(background_path)
            if settings.get("background_mode") != "sequence":
                background_durations.append(probe_duration(background_path))
            db_patch("render_jobs", {"id": job_id}, {"progress": 10 + int((index + 1) / len(background_assets) * 5)})
        duration, subtitle_cues = render_video(
            project, music_asset, background_assets[0], music_path, background_paths[0],
            output_path, folder, job_id, background_paths=background_paths,
            background_durations=background_durations
        )
        # Simpan teks dan timing hasil transkripsi agar pengguna dapat mengedit
        # setiap baris pada render berikutnya tanpa transkripsi ulang.
        updated_settings = dict(settings)
        updated_settings["subtitle_cues"] = subtitle_cues
        db_patch("video_projects", {"id": project_id}, {"project_settings": updated_settings})
        db_patch("render_jobs", {"id": job_id}, {"progress": 90})
        # Gunakan path unik per job agar render ulang proyek yang sama tidak
        # berbenturan dengan objek MP4 hasil render sebelumnya di Supabase Storage.
        output_object = f"{job['user_id']}/{project_id}/{job_id}.mp4"
        storage_upload("rendered-videos", output_object, output_path)
        reference_path = folder / "thumbnail-reference.jpg"
        reference_time = max(0.2, min(duration * 0.40, duration - 0.2))
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-ss", f"{reference_time:.3f}", "-i", str(output_path),
            "-frames:v", "1", "-vf", "scale=768:-2", "-q:v", "3",
            str(reference_path),
        ], check=True, timeout=120)
        reference_object = f"{job['user_id']}/{project_id}-reference.jpg"
        storage_upload_image("youtube-thumbnails", reference_object, reference_path)
        db_patch("video_projects", {"id": project_id}, {
            "status": "completed",
            "output_bucket": "rendered-videos",
            "output_path": output_object,
            "output_duration_seconds": round(duration, 3),
            "render_error": None,
        })
        db_patch("render_jobs", {"id": job_id}, {
            "status": "completed", "progress": 100, "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "error_message": None,
        })
        print(f"[DONE] job={job_id} project={project_id} duration={duration:.2f}s output={output_object}", flush=True)

def fail_job(job, error):
    message = str(error)[:4000]
    try:
        db_patch("render_jobs", {"id": job["job_id"]}, {
            "status": "failed", "error_message": message,
            "finished_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        })
        db_patch("video_projects", {"id": job["project_id"]}, {
            "status": "failed", "render_error": message,
        })
    except Exception:
        traceback.print_exc()
    print(f"[FAILED] job={job.get('job_id')} error={message}", flush=True)


def claim_job():
    result = api("POST", "/rest/v1/rpc/claim_next_render_job", json={})
    return result[0] if result else None


def main():
    print("[KUBANGKATA] FFmpeg worker started; waiting for render jobs.", flush=True)
    while True:
        try:
            job = claim_job()
            if not job:
                time.sleep(POLL_SECONDS)
                continue
            print(f"[START] job={job['job_id']} project={job['project_id']}", flush=True)
            try:
                process_job(job)
            except Exception as error:
                traceback.print_exc()
                fail_job(job, error)
        except Exception:
            traceback.print_exc()
            time.sleep(POLL_SECONDS)


if __name__ == "__main__":
    main()
