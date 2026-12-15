"""Encode independent RGB WebP frames for the README; avoid delta-frame trails."""
import subprocess
import sys
from pathlib import Path
from PIL import Image

width, height = 768, 432
source, target = sys.argv[1:3]
decoder = subprocess.Popen(
    ['ffmpeg', '-v', 'error', '-i', source, '-vf',
     f'scale={width}:{height}:flags=lanczos,fps=30',
     '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    stdout=subprocess.PIPE,
)
frames = []
while True:
    data = decoder.stdout.read(width * height * 3)
    if not data:
        break
    assert len(data) == width * height * 3, 'Incomplete frame'
    frames.append(Image.frombytes('RGB', (width, height), data))
assert decoder.wait() == 0 and len(frames) == 450
durations = [round((i+1)*1000/30)-round(i*1000/30) for i in range(len(frames))]
frames[0].save(target, save_all=True, append_images=frames[1:],
               duration=durations, loop=0, quality=82, method=3,
               kmin=0, kmax=1, allow_mixed=False, minimize_size=False)
with Image.open(target) as animation:
    assert animation.size == (768,432) and animation.n_frames == 450
    assert animation.info.get('loop') == 0
    elapsed = 0
    for i in range(animation.n_frames):
        animation.seek(i)
        animation.load()
        elapsed += animation.info['duration']
    assert elapsed == 15000
size = Path(target).stat().st_size
assert size < 25000000
print(f'Clean WebP: 768x432, 450 frames, {elapsed}ms, {size} bytes')
