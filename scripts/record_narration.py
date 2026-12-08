#!/usr/bin/env python3
"""Record the narrator's lines with Kokoro (the Spelling Tool's voice).

Usage: python3 scripts/record_narration.py lines.json src/narration/clips

Needs `pip install kokoro-onnx soundfile` and the model files
kokoro-v1.0.onnx and voices-v1.0.bin (from the kokoro-onnx GitHub release
"model-files-v1.0") in $KOKORO_DIR, plus ffmpeg on the PATH.

Voice af_heart at speed 0.85, as tuned for K-5 listeners in the Spelling
Tool. Each clip is trimmed, levelled to a 0.9 peak and saved as a small mono
MP3. Clips are named by the line's hash, so only new or changed lines are
recorded again; clips for lines that no longer exist are deleted.
"""
import json, os, subprocess, sys, tempfile

import numpy as np
import soundfile as sf
from kokoro_onnx import Kokoro

VOICE, SPEED = 'af_heart', 0.85

def trim_and_level(x, sr):
    a = np.abs(x)
    thr = max(1e-4, a.max() * 0.02)
    idx = np.where(a > thr)[0]
    if len(idx):
        pad = int(sr * 0.06)
        x = x[max(0, idx[0] - pad): min(len(x), idx[-1] + pad)]
    peak = np.abs(x).max()
    return x * (0.9 / peak) if peak > 0 else x

def main():
    lines = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    os.makedirs(out, exist_ok=True)
    want = {l['key'] for l in lines}
    for f in os.listdir(out):
        if f.endswith('.mp3') and f[:-4] not in want:
            os.remove(os.path.join(out, f))
    todo = [l for l in lines if not os.path.exists(os.path.join(out, l['key'] + '.mp3'))]
    print(f'{len(lines)} lines, {len(todo)} to record')
    if not todo:
        return
    d = os.environ.get('KOKORO_DIR', '.')
    k = Kokoro(os.path.join(d, 'kokoro-v1.0.onnx'), os.path.join(d, 'voices-v1.0.bin'))
    for i, l in enumerate(todo):
        samples, sr = k.create(l['text'], voice=VOICE, speed=SPEED, lang='en-us')
        samples = trim_and_level(np.asarray(samples, dtype=np.float32), sr)
        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as t:
            sf.write(t.name, samples, sr)
            subprocess.run(['ffmpeg', '-v', 'error', '-y', '-i', t.name, '-ac', '1', '-ar', '24000',
                            '-codec:a', 'libmp3lame', '-b:a', '40k', os.path.join(out, l['key'] + '.mp3')], check=True)
            os.unlink(t.name)
        print(f'  {i + 1}/{len(todo)} {l["key"]} {l["text"][:60]}')

if __name__ == '__main__':
    main()
