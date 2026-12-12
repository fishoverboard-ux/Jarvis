"""Downloading videos, pulling out frames and transcribing speech."""
import base64
import glob
import json
import os
import re
import subprocess
import tempfile

import requests

PREVIEW_UA = "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)"
BROWSER_UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
              "(KHTML, like Gecko) Version/17.0 Safari/605.1.15")


def fetch(url, ua=BROWSER_UA, cookies=None, timeout=30):
    headers = {"User-Agent": ua, "Accept-Language": "en-GB,en;q=0.9"}
    if cookies:
        headers["Cookie"] = cookies
    r = requests.get(url, headers=headers, timeout=timeout)
    r.raise_for_status()
    return r


def download_with_ytdlp(url, workdir, youtube=False):
    """Returns (video_path or None, info dict, subtitle text or None)."""
    out = os.path.join(workdir, "video.%(ext)s")
    fmt = "worst[ext=mp4][height>=240]/worst[ext=mp4]/worst" if youtube else "best[height<=720][ext=mp4]/best[height<=720]/best"
    cmd = ["yt-dlp", "--no-playlist", "--no-progress", "--max-filesize", "300M",
           "-f", fmt, "-o", out, "--write-info-json",
           "--write-subs", "--write-auto-subs", "--sub-langs", "en.*,en", "--sub-format", "vtt",
           "--retries", "3", "--js-runtimes", "node", url]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    print(result.stdout[-2000:], result.stderr[-2000:])
    info = {}
    for path in glob.glob(os.path.join(workdir, "*.info.json")):
        with open(path, encoding="utf-8") as fh:
            info = json.load(fh)
    # Only a finished download counts (yt-dlp leaves .part/.ytdl files when it stops part-way).
    video = next((p for p in glob.glob(os.path.join(workdir, "video.*"))
                  if not p.endswith((".json", ".vtt", ".part", ".ytdl", ".temp"))), None)
    if video and result.returncode != 0 and not has_audio(video) and duration(video) <= 0:
        video = None
    subs = None
    vtts = sorted(glob.glob(os.path.join(workdir, "*.vtt")))
    if vtts:
        subs = vtt_to_text(open(vtts[0], encoding="utf-8").read())
    return video, info, subs


def vtt_to_text(vtt):
    lines, last = [], None
    for line in vtt.splitlines():
        line = line.strip()
        if not line or line == "WEBVTT" or "-->" in line or re.match(r"^(Kind|Language|NOTE)\b", line) or line.isdigit():
            continue
        line = re.sub(r"<[^>]+>", "", line).strip()
        if line and line != last:
            lines.append(line)
            last = line
    return " ".join(lines) or None


def download_file(url, path):
    with requests.get(url, headers={"User-Agent": BROWSER_UA}, stream=True, timeout=120) as r:
        r.raise_for_status()
        with open(path, "wb") as fh:
            for chunk in r.iter_content(1 << 20):
                fh.write(chunk)
    return path


def duration(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration",
                          "-of", "default=nw=1:nk=1", video], capture_output=True, text=True)
    try:
        return float(out.stdout.strip())
    except ValueError:
        return 0.0


def frames(video, max_frames=20):
    """Evenly spaced stills as base64 JPEGs, for reading on-screen text."""
    length = duration(video)
    if length <= 0:
        return []
    count = int(min(max_frames, max(6, length // 4)))
    folder = tempfile.mkdtemp()
    images = []
    for i in range(count):
        t = length * (i + 0.5) / count
        path = os.path.join(folder, f"f{i:02d}.jpg")
        subprocess.run(["ffmpeg", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", video, "-frames:v", "1",
                        "-vf", "scale='min(1024,iw)':-2", "-q:v", "4", path, "-y"], check=False)
        if os.path.exists(path):
            with open(path, "rb") as fh:
                images.append(base64.standard_b64encode(fh.read()).decode())
    return images


def image_b64(url):
    try:
        data = fetch(url).content
    except Exception:
        return None
    folder = tempfile.mkdtemp()
    src, dst = os.path.join(folder, "in"), os.path.join(folder, "out.jpg")
    open(src, "wb").write(data)
    subprocess.run(["ffmpeg", "-loglevel", "error", "-i", src, "-vf", "scale='min(1024,iw)':-2", dst, "-y"], check=False)
    if not os.path.exists(dst):
        return None
    return base64.standard_b64encode(open(dst, "rb").read()).decode()


def photo_b64(path, max_side=1568):
    """A photo on disk as a base64 JPEG no bigger than max_side pixels, for Claude to read."""
    out = os.path.join(tempfile.mkdtemp(), "out.jpg")
    subprocess.run(["ffmpeg", "-loglevel", "error", "-i", path, "-frames:v", "1",
                    "-vf", f"scale='min({max_side},iw)':'min({max_side},ih)':force_original_aspect_ratio=decrease",
                    "-q:v", "3", out, "-y"], check=False)
    if not os.path.exists(out) or not os.path.getsize(out):
        print("Couldn't open photo:", os.path.basename(path))
        return None
    with open(out, "rb") as fh:
        return base64.standard_b64encode(fh.read()).decode()


def has_audio(video):
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index",
                          "-of", "csv=p=0", video], capture_output=True, text=True)
    return bool(out.stdout.strip())


def transcribe(video, max_minutes=40):
    """Speech to text with Whisper, running on the GitHub computer (free)."""
    if not has_audio(video):
        return None
    # Decode with ffmpeg ourselves and hand Whisper the raw samples: faster-whisper's own decoder uses PyAV,
    # and a PyAV update (Dec 2026) broke it ("open() got an unexpected keyword argument 'metadata_errors'").
    import numpy as np
    pcm = subprocess.run(["ffmpeg", "-loglevel", "error", "-i", video, "-t", str(max_minutes * 60),
                          "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], check=True, stdout=subprocess.PIPE).stdout
    samples = np.frombuffer(pcm, dtype="<f4")
    if not samples.size:
        return None
    from faster_whisper import WhisperModel
    size = "small" if samples.size / 16000 < 20 * 60 else "base"
    model = WhisperModel(size, device="cpu", compute_type="int8")
    segments, info = model.transcribe(samples, vad_filter=True, beam_size=5, condition_on_previous_text=False)
    text = " ".join(s.text.strip() for s in segments).strip()
    print(f"Transcribed {info.duration:.0f}s of {info.language} speech")
    return text or None
