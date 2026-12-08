"""Run one migrated Produksi Kata render job using the proven GETARAN renderer."""
import os
import subprocess
import re
import sys
import time
import traceback
from pathlib import Path

SOURCE_WORKER = Path(__file__).resolve().parents[1] / "getaran-source" / "render-worker"
if not SOURCE_WORKER.is_dir():
    raise RuntimeError("GETARAN render worker checkout is missing.")
sys.path.insert(0, str(SOURCE_WORKER))

import worker as engine  # noqa: E402

# KUBANGKATA's title is metadata, not spoken quote text. The legacy
# renderer prepends the title to the quote, so pass the quote as its
# narration text and leave the title out of the generated subtitles.
_original_generate_kata_bijak_speech = engine.generate_kata_bijak_speech
_original_process_job = engine.process_job
ACTIVE_NARRATION_STYLE = "menasihati"
ACTIVE_NARRATION_VOICE = "none"
ACTIVE_NARRATION_DURATION = 20
ACTIVE_TYPEWRITER_ENABLED = True


def remove_render_markers(text):
    """Remove internal opening/closing markers from rendered speech and subtitles."""
    value = re.sub(r"(?i)\b(?:hantang|hanting)\b", " ", str(text or ""))
    value = re.sub(r"\s+", " ", value).strip()
    value = re.sub(r"^[,;:—–-]+\s*|\s*[,;:—–-]+$", "", value)
    return value


def apply_narration_style(text, style):
    """Use natural Indonesian punctuation to cue pauses for the selected delivery style.

    Laras 0.2.1 accepts text, voice and takes (not emotion/SSML controls), so
    these are safe spoken-text prosody cues; the original on-screen quote stays unchanged.
    """
    value = re.sub(r"\s+", " ", str(text or "")).strip()
    if not value:
        return value
    style = style if style in {
        "menasihati", "bercerita", "sedih", "romantis", "tegas",
        "penuh_kasih", "inspiratif", "natural", "promosi_jualan"
    } else "menasihati"

    if style in ("menasihati", "penuh_kasih"):
        value = re.sub(r"^(Nak|Anakku|Nak,|Anakku,)[,;:]?\s*", r"\1... ", value, flags=re.IGNORECASE)
        value = re.sub(r"\s+(dan|tetapi|namun|karena|agar|supaya)\s+", lambda match: ", " + match.group(1).lower() + " ", value, flags=re.IGNORECASE)
        value = re.sub(r"\s+(perlakukan|ingatlah|jangan|ketahuilah)\s+", lambda match: ", " + match.group(1).lower() + " ", value, flags=re.IGNORECASE)
        value = re.sub(r",\s*,+", ", ", value)
    elif style == "bercerita":
        value = re.sub(r"\s+(lalu|kemudian|suatu hari|akhirnya)\s+", r", \1 ", value, flags=re.IGNORECASE)
    elif style == "sedih":
        value = re.sub(r",\s*", "... ", value)
        value = re.sub(r"\s+(tetapi|namun|meski)\s+", r"... \1 ", value, flags=re.IGNORECASE)
    elif style == "romantis":
        value = re.sub(r"\s+(dan|karena|saat|ketika)\s+", r", \1 ", value, flags=re.IGNORECASE)
    elif style == "tegas":
        value = re.sub(r",\s*", ", ", value)
    elif style == "inspiratif":
        value = re.sub(r"\s+(karena|maka|sehingga)\s+", r", \1 ", value, flags=re.IGNORECASE)
    elif style == "promosi_jualan":
        # Keep the cloned voice, but shape the spoken text for a more persuasive,
        # upbeat delivery using natural phrase breaks and emphasis punctuation.
        value = re.sub(
            r"\s+(dan|karena|jadi|sehingga|bahkan|tetapi|namun)\s+",
            lambda match: ", " + match.group(1).lower() + " ",
            value,
            flags=re.IGNORECASE,
        )
        # Give common sales/CTA openings a clear lead-in pause without changing words.
        value = re.sub(
            r"\s+\b(yuk|ayo|sekarang|bayangkan|coba|rasakan|nikmati|dapatkan|pesan|miliki|jangan lewatkan)\b",
            lambda match: ", " + match.group(1),
            value,
            flags=re.IGNORECASE,
        )
        # Use a slightly stronger cadence at persuasive transitions and calls to action.
        value = re.sub(r",\s*(yuk|ayo|sekarang|langsung)\b", r"... \1", value, flags=re.IGNORECASE)
        value = re.sub(r"\s+", " ", value).strip()
        value = re.sub(r",\s*,+", ", ", value)
        value = re.sub(r"([.!?…])\s*([,;:])", r"\1", value)
        if value and value[-1] not in ".!?…":
            value += "!"
    if value[-1] not in ".!?…":
        value += "!" if style in ("tegas", "inspiratif", "promosi_jualan") else "."
    return re.sub(r"\s+", " ", value).strip()


# Laras currently exposes no emotion/prosody controls. Keep its cloned voice,
# then apply a restrained, style-specific audio treatment and rebuild word timing.
# Values are (pitch shift in semitones, playback tempo multiplier).
AUDIO_STYLE_PRESETS = {
    "menasihati": (-0.4, 0.94),
    "bercerita": (0.0, 0.98),
    "sedih": (-1.0, 0.88),
    "romantis": (-0.35, 0.94),
    "tegas": (0.6, 1.03),
    "penuh_kasih": (-0.25, 0.92),
    "inspiratif": (0.65, 1.07),
    "natural": (0.0, 1.0),
    "promosi_jualan": (0.8, 1.10),
}


def apply_narration_audio_style(destination, style):
    """Apply subtle pitch/tempo differences without replacing the cloned voice."""
    semitones, tempo = AUDIO_STYLE_PRESETS.get(style, AUDIO_STYLE_PRESETS["menasihati"])
    if abs(semitones) < 0.001 and abs(tempo - 1.0) < 0.001:
        print(f"[TTS] Audio style {style}: natural/original audio.", flush=True)
        return

    destination = Path(destination)
    sample_rate = int(subprocess.check_output([
        "ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=sample_rate",
        "-of", "default=noprint_wrappers=1:nokey=1", str(destination)
    ], text=True).strip())
    pitch_factor = 2 ** (semitones / 12.0)
    # asetrate shifts pitch; atempo compensates its duration change and applies
    # the requested overall tempo. This keeps the selected cloned timbre intact.
    tempo_after_pitch = tempo / pitch_factor
    filter_chain = (
        f"asetrate={sample_rate}*{pitch_factor:.8f},"
        f"aresample={sample_rate},atempo={tempo_after_pitch:.8f},"
        "aresample=async=1:first_pts=0"
    )
    styled_path = destination.with_name(destination.stem + ".styled.wav")
    try:
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-i", str(destination), "-vn", "-af", filter_chain,
            "-c:a", "pcm_s16le", "-ar", str(sample_rate), str(styled_path)
        ], check=True, capture_output=True, text=True, timeout=600)
        if not styled_path.is_file() or styled_path.stat().st_size < 1000:
            raise RuntimeError("Audio hasil pengolahan intonasi kosong.")
        styled_path.replace(destination)
    finally:
        if styled_path.exists():
            styled_path.unlink()


def generate_quote_only_speech(title, quote, destination, voice="id-ID-GadisNeural"):
    if ACTIVE_NARRATION_VOICE == "none":
        # Keep the visual typewriter workflow active without synthesizing speech.
        # A silent audio bed provides a stable render duration and leaves optional
        # background music available to the normal mixer.
        subprocess.run([
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "lavfi", "-i", "anullsrc=channel_layout=stereo:sample_rate=44100",
            "-t", str(ACTIVE_NARRATION_DURATION), "-c:a", "libmp3lame", "-b:a", "128k",
            str(destination)
        ], check=True, capture_output=True, text=True, timeout=120)
        print(
            f"[TTS] Tanpa suara narasi; video berjalan {ACTIVE_NARRATION_DURATION} detik.",
            flush=True,
        )
        return []
    styled_quote = apply_narration_style(remove_render_markers(quote), ACTIVE_NARRATION_STYLE)
    print(f"[TTS] Gaya intonasi suara kloning: {ACTIVE_NARRATION_STYLE}", flush=True)
    original_words = _original_generate_kata_bijak_speech(
        styled_quote, "", destination, voice=voice
    )
    apply_narration_audio_style(destination, ACTIVE_NARRATION_STYLE)
    if ACTIVE_NARRATION_STYLE == "natural":
        return original_words
    # Re-transcribe the processed audio so karaoke/subtitle timing follows
    # the new tempo rather than the unprocessed Laras audio.
    duration = engine.probe_duration(str(destination))
    words = engine.transcribe_music_words(str(destination), duration)
    if not words:
        raise RuntimeError("Audio intonasi berhasil diproses, tetapi sinkronisasi kata gagal dibuat.")
    print(f"[TTS] Intonasi {ACTIVE_NARRATION_STYLE} diterapkan; sinkronisasi diperbarui ({len(words)} kata).", flush=True)
    return words




# Select and reuse a short, mood-matched excerpt from long background music.
def analyze_quote_music_mood(text):
    value = str(text or "").lower()
    groups = {
        "sedih": (("sedih", "luka", "kehilangan", "rindu", "air mata", "patah hati", "duka", "sendiri", "penyesalan"), -1.8, -0.004),
        "motivasi": (("bangkit", "semangat", "berjuang", "sukses", "mimpi", "percaya diri", "pantang menyerah", "tujuan", "usaha", "disiplin"), 1.8, 0.006),
        "romantis": (("cinta", "kasih", "sayang", "rindu", "hati", "setia", "bersama"), -0.2, 0.001),
        "tenang": (("tenang", "damai", "syukur", "sabar", "ikhlas", "berserah", "hening", "doa"), -1.2, -0.003),
    }
    best = ("natural", 0.0, 0.0, 0)
    for name, (words, energy_shift, brightness_shift) in groups.items():
        score = sum(2 if " " in word else 1 for word in words if word in value)
        if score > best[3]:
            best = (name, energy_shift, brightness_shift, score)
    return best[:3]


def choose_music_excerpt(music_path, quote, excerpt_seconds=20.0, selection_seed=""):
    import array
    import hashlib
    import math
    import sys

    duration = engine.probe_duration(str(music_path))
    if not 120 <= duration <= 360:
        raise RuntimeError(
            f"Musik latar harus berdurasi 2–6 menit; file terpilih berdurasi {duration / 60:.1f} menit."
        )
    sample_rate = 11025
    decoded = subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(music_path),
            "-vn", "-ac", "1", "-ar", str(sample_rate), "-f", "s16le", "pipe:1",
        ],
        check=True, capture_output=True, timeout=240,
    ).stdout
    samples = array.array("h")
    samples.frombytes(decoded[:len(decoded) - (len(decoded) % 2)])
    if sys.byteorder != "little":
        samples.byteswap()
    if len(samples) < int(sample_rate * excerpt_seconds):
        raise RuntimeError("Audio musik terlalu pendek atau tidak dapat dibaca.")

    # One-second RMS and zero-crossing features are enough to rank candidate
    # passages without requiring a separate machine-learning/audio package.
    rms_db, crossing_rates = [], []
    for offset in range(0, len(samples) - sample_rate + 1, sample_rate):
        chunk = samples[offset:offset + sample_rate]
        energy = sum(value * value for value in chunk) / len(chunk)
        rms_db.append(10.0 * math.log10(max(energy, 1.0)))
        crossings = sum(1 for left, right in zip(chunk, chunk[1:]) if (left < 0 <= right) or (left >= 0 > right))
        crossing_rates.append(crossings / max(1, len(chunk) - 1))
    if not rms_db:
        raise RuntimeError("Analisis musik gagal membaca karakter audio.")

    mood, energy_shift, brightness_shift = analyze_quote_music_mood(quote)
    track_energy = sum(rms_db) / len(rms_db)
    track_brightness = sum(crossing_rates) / len(crossing_rates)
    target_energy = track_energy + energy_shift
    target_brightness = max(0.005, track_brightness + brightness_shift)
    window = int(round(excerpt_seconds))
    last_start = max(0, int(duration - excerpt_seconds))
    candidate_starts = list(range(0, last_start + 1, 5))
    if not candidate_starts or candidate_starts[-1] != last_start:
        candidate_starts.append(last_start)

    ranked_candidates = []
    for start in candidate_starts:
        first = min(len(rms_db), start)
        last = min(len(rms_db), first + window)
        if last - first < window - 1:
            continue
        levels = rms_db[first:last]
        brightness = crossing_rates[first:last]
        mean_level = sum(levels) / len(levels)
        mean_brightness = sum(brightness) / len(brightness)
        variation = math.sqrt(sum((level - mean_level) ** 2 for level in levels) / len(levels))
        # Rank by mood match, consistent musical energy, and avoid near-silence.
        score = (
            abs(mean_level - target_energy)
            + 35.0 * abs(mean_brightness - target_brightness)
            + 0.30 * variation
            + max(0.0, -42.0 - mean_level) * 2.0
        )
        ranked_candidates.append((score, start))

    if not ranked_candidates:
        raise RuntimeError("Tidak ditemukan potongan musik yang sesuai.")

    ranked_candidates.sort(key=lambda item: (item[0], item[1]))
    # Choose deterministically among the best-matching passages. This keeps
    # each project repeatable while preventing every quote in the same mood
    # from receiving the exact same 20-second section.
    choice_count = max(1, (len(ranked_candidates) + 4) // 5)
    seed = str(selection_seed or quote or music_path).encode("utf-8")
    choice_index = int.from_bytes(hashlib.sha256(seed).digest()[:4], "big") % choice_count
    best_start = ranked_candidates[choice_index][1]
    return float(best_start), float(excerpt_seconds), mood


_original_render_video = engine.render_video


def render_kubangkata_video(project, music_asset, background_asset, music_path, background_path,
                            output_path, workdir, job_id, narration_path=None, narration_words=None):
    settings = project.get("project_settings") or {}
    if isinstance(settings, str):
        try:
            import json
            settings = json.loads(settings)
        except (TypeError, ValueError):
            settings = {}
    if settings.get("workflow_type") != "kata_bijak" or not music_path or not narration_path:
        return _original_render_video(
            project, music_asset, background_asset, music_path, background_path,
            output_path, workdir, job_id, narration_path=narration_path,
            narration_words=narration_words,
        )

    music_duration = engine.probe_duration(str(music_path))
    start, excerpt_duration, mood = choose_music_excerpt(
        music_path,
        (project.get("quote_text") or "") + " " + (project.get("title") or ""),
        excerpt_seconds=20.0,
        selection_seed=project.get("id") or project.get("project_id") or job_id,
    )
    narration_duration = engine.probe_duration(str(narration_path))
    excerpt_path = Path(workdir) / "music-excerpt.wav"
    bed_path = Path(workdir) / "music-bed.wav"
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-ss", f"{start:.3f}", "-i", str(music_path),
            "-t", f"{excerpt_duration:.3f}", "-vn", "-ac", "2", "-ar", "44100",
            "-c:a", "pcm_s16le", str(excerpt_path),
        ],
        check=True, capture_output=True, text=True, timeout=180,
    )
    # Repeat the selected 20-second passage. No spoken narration is used;
    # compensate for the legacy mixer gain so music is the main audio at full level.
    fade_out_start = max(0.0, narration_duration - 0.8)
    subprocess.run(
        [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-stream_loop", "-1", "-i", str(excerpt_path),
            "-t", f"{narration_duration:.3f}",
            "-af", f"afade=t=in:st=0:d=0.8,afade=t=out:st={fade_out_start:.3f}:d=0.8,volume=12.5",
            "-ac", "2", "-ar", "44100", "-c:a", "pcm_f32le", str(bed_path),
        ],
        check=True, capture_output=True, text=True, timeout=240,
    )
    print(
        f"[MUSIC] Source={music_duration / 60:.1f}min; selected={start:.1f}s–"
        f"{start + excerpt_duration:.1f}s ({excerpt_duration:.0f}s); "
        f"mood={mood}; repeated for {narration_duration:.1f}s.",
        flush=True,
    )
    return _original_render_video(
        project, music_asset, background_asset, str(bed_path), background_path,
        output_path, workdir, job_id, narration_path=narration_path,
        narration_words=narration_words,
    )


engine.render_video = render_kubangkata_video


def process_kubangkata_job(job):
    global ACTIVE_NARRATION_STYLE, ACTIVE_NARRATION_VOICE, ACTIVE_NARRATION_DURATION, ACTIVE_TYPEWRITER_ENABLED
    rows = engine.api(
        "GET",
        "/rest/v1/produksi_kata_projects",
        params={"id": "eq." + str(job["project_id"]), "select": "project_settings", "limit": 1},
    )
    settings = (rows[0].get("project_settings") or {}) if rows else {}
    if isinstance(settings, str):
        try:
            import json
            settings = json.loads(settings)
        except (TypeError, ValueError):
            settings = {}
    ACTIVE_NARRATION_STYLE = settings.get("narration_style") or "menasihati"
    ACTIVE_NARRATION_VOICE = "none"
    ACTIVE_NARRATION_DURATION = 20
    ACTIVE_TYPEWRITER_ENABLED = settings.get("typing_effect_enabled", True) is not False
    try:
        return _original_process_job(job)
    finally:
        ACTIVE_NARRATION_STYLE = "menasihati"
        ACTIVE_NARRATION_VOICE = "none"
        ACTIVE_NARRATION_DURATION = 20
        ACTIVE_TYPEWRITER_ENABLED = True


engine.generate_kata_bijak_speech = generate_quote_only_speech

# Produksi Kata uses the same large typewriter text treatment as Buat Video,
# not the small two-line karaoke subtitle layout used for music lyrics.
_original_make_karaoke_sequence = engine.make_karaoke_sequence


def make_kubangkata_text_sequence(duration, folder, music_path, quote, project, words_override=None):
    settings = project.get("project_settings") or {}
    if isinstance(settings, str):
        try:
            import json
            settings = json.loads(settings)
        except (TypeError, ValueError):
            settings = {}
    if settings.get("workflow_type") != "kata_bijak":
        return _original_make_karaoke_sequence(
            duration, folder, music_path, quote, project, words_override=words_override
        )
    text_project = dict(project)
    text_project.update({
        "text_size": settings.get("text_size", 80),
        "text_color": settings.get("text_color", "white"),
        "text_position": settings.get("text_position", "center"),
    })
    speed_ms = max(25, min(100, int(settings.get("typing_speed_ms", 55)))) if settings.get("typing_effect_enabled", True) is not False else 1
    print(
        f"[TEXT] Produksi Kata: large typewriter text "
        f"size={text_project['text_size']} color={text_project['text_color']} "
        f"position={text_project['text_position']} speed={speed_ms}ms",
        flush=True,
    )
    return engine.make_typewriter_sequence(
        remove_render_markers(quote), speed_ms, duration, folder, text_project
    )


engine.make_karaoke_sequence = make_kubangkata_text_sequence
engine.process_job = process_kubangkata_job

SOURCE_USER_FOLDER = "getaran-import/b48efd1a-7c41-4bb1-b921-77adf73b3b77/b48efd1a-7c41-4bb1-b921-77adf73b3b77"
BUCKET_MAP = {
    "gv-backgrounds": "produksi-kata-backgrounds",
    "gv-music": "produksi-kata-music",
    "gv-thumbnails": "produksi-kata-thumbnails",
    "gv-rendered-videos": "produksi-kata-rendered",
    "gv-voice-samples": "produksi-kata-voice-samples",
    "gv-videos": "produksi-kata-videos",
}
TABLE_MAP = {
    "/rest/v1/gv_video_projects": "/rest/v1/produksi_kata_projects",
    "/rest/v1/gv_media_assets": "/rest/v1/produksi_kata_assets",
    "/rest/v1/gv_render_jobs": "/rest/v1/produksi_kata_render_jobs",
}

_original_api = engine.api
_original_download = engine.storage_download
_original_upload = engine.storage_upload
_original_upload_image = engine.storage_upload_image
_original_list_names = engine.storage_list_names


def mapped_api(method, path, **kwargs):
    for old, new in TABLE_MAP.items():
        if path.startswith(old):
            path = path.replace(old, new, 1)
            break
    for old, new in BUCKET_MAP.items():
        list_marker = "/storage/v1/object/list/" + old
        if path.startswith(list_marker):
            path = path.replace(list_marker, "/storage/v1/object/list/" + new, 1)
            break
        marker = "/storage/v1/object/" + old
        if path.startswith(marker):
            path = path.replace(marker, "/storage/v1/object/" + new, 1)
            break
    if method.upper() == "PATCH" and path.startswith("/rest/v1/produksi_kata_projects"):
        values = kwargs.get("json")
        if isinstance(values, dict) and values.get("output_bucket") == "gv-rendered-videos":
            values["output_bucket"] = "produksi-kata-rendered"
    result = _original_api(method, path, **kwargs)
    # Clean only the in-memory render payload; saved source text is untouched.
    if method.upper() == "GET" and path.startswith("/rest/v1/produksi_kata_projects"):
        for project in result or []:
            if isinstance(project, dict) and "quote_text" in project:
                project["quote_text"] = remove_render_markers(project.get("quote_text"))
    return result


engine.api = mapped_api


def mapped_download(bucket, object_path, destination):
    return _original_download(BUCKET_MAP.get(bucket, bucket), object_path, destination)


def mapped_upload(bucket, object_path, source):
    return _original_upload(BUCKET_MAP.get(bucket, bucket), object_path, source)


def mapped_upload_image(bucket, object_path, source):
    return _original_upload_image(BUCKET_MAP.get(bucket, bucket), object_path, source)


def mapped_list_names(bucket, prefix):
    return _original_list_names(BUCKET_MAP.get(bucket, bucket), prefix)


engine.storage_download = mapped_download
engine.storage_upload = mapped_upload
engine.storage_upload_image = mapped_upload_image
engine.storage_list_names = mapped_list_names
engine.VOICE_SAMPLE_USER_ID = SOURCE_USER_FOLDER
engine.LARAS_MODELS_DIR = os.getenv("LARAS_MODELS_DIR", "/home/runner/.cache/laras/models")

DESTINATION_USER_ID = "4870f023-443a-4c5d-99ca-ec09358e636f"


def download_latest_migrated_voice_sample(destination, gender="female"):
    candidates = []
    for prefix in (SOURCE_USER_FOLDER, DESTINATION_USER_ID):
        rows = engine.api(
            "POST",
            "/storage/v1/object/list/produksi-kata-voice-samples",
            json={"prefix": prefix, "limit": 1000, "offset": 0, "sortBy": {"column": "created_at", "order": "desc"}},
        )
        for row in rows or []:
            name = row.get("name", "")
            if not name or not name.lower().endswith((".mp3", ".wav")):
                continue
            basename = name.rsplit("/", 1)[-1].lower()
            is_male = basename.startswith("male-") or basename.endswith(("-pa2.mp3", "-pa2.wav"))
            if (gender == "male") != is_male:
                continue
            path = name if name.startswith(prefix + "/") else prefix + "/" + name
            candidates.append((row.get("created_at") or row.get("updated_at") or "", path))
    if not candidates:
        label = "laki-laki" if gender == "male" else "perempuan"
        raise RuntimeError(f"Sampel suara kloning {label} tidak ditemukan. Upload sampel pada menu Produksi Kata.")
    candidates.sort(key=lambda item: item[0], reverse=True)
    object_path = candidates[0][1]
    engine.storage_download("gv-voice-samples", object_path, destination)
    if os.path.getsize(destination) < 10_000:
        raise RuntimeError("File sampel suara privat terlalu kecil atau tidak valid.")
    print(f"[TTS] Sampel suara privat siap digunakan: {Path(object_path).name}", flush=True)


engine.download_latest_voice_sample = download_latest_migrated_voice_sample


from functools import lru_cache


@lru_cache(maxsize=1)
def load_kubangkata_logo():
    from PIL import Image
    logo_path = Path(__file__).resolve().parent / "assets" / "kubangkata-logo.png"
    if not logo_path.is_file():
        raise RuntimeError(f"Logo KUBANGKATA tidak ditemukan: {logo_path}")
    with Image.open(logo_path) as source:
        logo = source.convert("RGBA")
    bounds = logo.getchannel("A").getbbox()
    if bounds:
        logo = logo.crop(bounds)
    max_width, max_height = 440, 160
    scale = min(max_width / logo.width, max_height / logo.height, 1.0)
    return logo.resize((max(1, round(logo.width * scale)), max(1, round(logo.height * scale))), Image.Resampling.LANCZOS)


engine.load_channel_logo = load_kubangkata_logo


def claim_job():
    rows = engine.api(
        "GET",
        "/rest/v1/produksi_kata_render_jobs",
        params={"status": "eq.queued", "select": "id,project_id,user_id", "order": "created_at.asc", "limit": 1},
    )
    if not rows:
        return None
    row = rows[0]
    claimed = engine.api(
        "PATCH",
        "/rest/v1/produksi_kata_render_jobs",
        params={"id": "eq." + row["id"], "status": "eq.queued"},
        json={"status": "processing", "progress": 1, "started_at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())},
        headers={**engine.HEADERS, "Prefer": "return=representation"},
    )
    if not claimed:
        return None
    return {"job_id": row["id"], "project_id": row["project_id"], "user_id": row["user_id"]}


def main():
    print("[KUBANGKATA] Produksi Kata batch renderer started.", flush=True)
    processed = 0
    failed = 0
    while True:
        job = claim_job()
        if not job:
            break
        print(f"[START] job={job['job_id']} project={job['project_id']}", flush=True)
        try:
            engine.process_job(job)
            processed += 1
            print(f"[DONE] project={job['project_id']}", flush=True)
        except Exception as error:
            traceback.print_exc()
            failed += 1
            engine.fail_job(job, error)
            print(f"[FAILED] project={job['project_id']}: {error}", flush=True)
    print(f"[KUBANGKATA] Batch complete: {processed} completed, {failed} failed.", flush=True)
    if failed:
        raise RuntimeError(f"{failed} Produksi Kata job(s) failed; check the individual project errors.")


if __name__ == "__main__":
    main()
