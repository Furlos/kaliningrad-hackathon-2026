# Scroll story · Blender integration

This branch is an isolated visual prototype. Production remains on main with required PostgreSQL.

Six normalized stops: 0 / .20 / .43 / .65 / .82 / 1. Corresponding 360-frame keys: 1 / 73 / 155 / 234 / 295 / 360. Browser scroll drives the same normalized timeline in either direction. No wheel interception, no automatic navigation; chapter buttons, skip, and /app CTA are always available. Reduced-motion mode uses manual chapter buttons.

## Render handoff
- 1280×720, 24 FPS, frames 1–360, PNG source master, no text or UI baked in.
- Center product composition in the right-hand stage itself. Prefer full-frame visual with safe margins; alpha if practical. Keep scene background dark green or transparent.
- Delivery: blend + scripts + 6 keyframes + low-resolution preview MP4 + frame sequence.
- Encode to WebP using e.g. ffmpeg -i frame_%04d.png -c:v libwebp -quality 82 frame_%04d.webp
- Put files under frontend/public/motion/frames/ and edit manifest.json (enabled: true). Validate numbering and count first. Do not set enabled until all assets exist. Current manifest deliberately disabled.
- Optional sequence player loads four requests at a time, keeps 22 decoded bitmaps, disposes cache off-page, restores procedural scene on a missing frame. WebP must be tested with real files. Rendering currently uses procedural Three.js, not Astra animation.
- No audio on scroll. The promotional film is separate. Don't add vendor or product claims not represented in official catalog.

## Actual Astra render (2026-12-15)
The uploaded 1920×1080, 30 FPS, 15-second MP4 is stored at `frontend/public/motion/Autosnab_FHD_30fps.mp4`. The scroll stage now seeks this local silent video in both directions. The original procedural renderer remains visible until video decode succeeds and is restored on errors. The frame-sequence manifest stays disabled; no WebP frames are required. The Node static handler streams MP4 and supports HTTP byte ranges. Chapter timing currently uses normalized progress; visual synchronization and seek latency must be reviewed on the deployed preview. If a browser cannot decode H.264, the procedural fallback remains available. No production branch changes.

## Scrub optimization
The master MP4 is kept unchanged. The frontend postbuild generates a 1280×720 30 FPS all-intra H.264 derivative, faststart, CRF 22, and a poster and product crop from the same source. The browser coalesces seeks and uses 45 ms damping (disabled in reduced-motion mode). No direct playback or audio. A missing optimized video uses the existing procedural fallback. Build uses system FFmpeg or a pinned npm installer when unavailable.
