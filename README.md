# Festive Photo Booth

A private, single-iPad photobooth for portrait and landscape. No backend, accounts, uploads or saved gallery. Camera pixels stay in memory until a PNG is handed to the native share sheet or downloaded. Retake and closing the app discard the in-memory review.

## Run

Use Node **22.12+** (validated here on Node 26.8.1).

```sh
npm ci
npm run dev
npm test
npm run build
npm run preview
# Optional real-model browser checks, with synthetic camera input:
npx playwright install chromium
npm run test:browser
```

Camera requires HTTPS or localhost. Tap the camera icon to unlock audio and request the front camera. First model load can take a moment; loading and permission errors are visible. Hidden tabs release camera/model resources. Return and tap the camera again. The native share sheet retains review when cancelled; if sharing is unavailable/fails, a PNG downloads instead. An adult uses **Save Image** in iOS's share sheet (or saves the downloaded image). No automatic Photos-library access is claimed.

## Layout and decorations

Portrait and landscape share four categories: Backgrounds, Props, Single person and Group. With no cutout selected, preview and capture retain the entire camera image. Selecting a cutout switches both to a portrait photo that shows the complete artwork. The camera is proportionally reduced behind the face openings with a fixed, per-art placement and no adjustment controls. Line up faces with the openings; group spacing still depends on the artwork. The wordless pine-green, cream and red controls use local icons with screen-reader names. Landscape uses a compact side rail and vertical thumbnail picker; portrait uses a bottom dock and temporary horizontal tray. Choosing an item closes the picker; tap its category to reopen. Choices remain 120px. Tablet controls are 88px square. Phone category controls are 48px wide and 56px high; shutter and review controls are 56px square. No controls cover the photo. Rotate without restarting the camera or losing a review.

## Effects and artwork

`public/assets.json` is the only asset catalog. Add an image to `public/assets/` and an entry to the appropriate array; no TypeScript changes are needed. IDs must be unique within a category, lowercase kebab-case; each catalog array needs `none`. Both cutout pickers include None; only one cutout can be active. Opening another category keeps the current selection until you choose an item. `thumb` is an optional local image path. Invalid anchors, paths, non-finite tuning values and missing images fail startup visibly rather than silently losing effects.

- Background: `{ "id": "snow", "type": "image", "src": "/assets/backgrounds/snow.png" }` (or `type: none/blur`).
- Prop: `{ "id": "snow-hat", "layers": [{ "src": "/assets/props/snow-hat.png", "anchor": "forehead", "widthScale": 1.4, "offsetY": -0.25, "attachment": { "x": 0.5, "y": 0.75 } }] }`.
- Cutout (in `cutouts`): `{ "id": "santa", "name": "Santa", "category": "single", "src": "/assets/cutouts/07-santa.png", "thumb": "/assets/cutouts/thumbs/07-santa.png" }`. Use `group` for multi-person artwork. Cutouts use the supplied 3508:4961 portrait aspect.

Props contain ordered layers of transparent PNGs. Each layer has its own anchor, scale, offset and attachment point. The normalized attachment point sets where the PNG meets the face anchor; each coordinate ranges from 0 to 1. Eyes use outer-eye width (33 to 263); all other anchors use face width (234 to 454). Anchors: forehead=10, eyes=168, upperLip=164, chin=152, nose=1. Offset is a fraction of face height along the tilted face's vertical axis; negative moves up. Rotation follows the eye line. Each layer retains its image aspect ratio. One selected prop applies all its layers to up to four faces.

Cutouts are complete holiday scenes with transparent face openings. Their full art stays visible in preview and PNG capture. Camera pixels, segmentation masks, blur and prop anchors use the same proportional placement. Cutout capture retains the camera height. Without artwork, capture retains the full camera dimensions.

Single- and two-person cutouts fit the camera within the artwork width and 55% of its height. The camera grows only enough to cover the openings, with a 1% artwork-height margin on each side. Three-person cutouts map the mirrored camera's left, middle and right thirds to separate openings. Each third scales proportionally, so people can stand closer without exposing gaps. Preview and capture use the same placement. Physical iPad distance and alignment still need testing; synthetic patterns do not prove real-face fit.

The four backgrounds, costume props and 15 holiday cutouts are user-supplied artwork from `transparent/`. No external license or CC0 dedication is asserted for those files. Copy `transparent/bg1.png` through `bg4.png` into `public/assets/backgrounds/` to replace the backgrounds. App launcher icons are original project artwork dedicated to CC0. `npm run assets:generate` regenerates the icons and restores the old generated backgrounds; copy the supplied backgrounds again after running it. Run `sh scripts/prepare-costumes.sh` to regenerate the costume images and thumbnails; this requires ImageMagick. Originals are preserved unchanged and are not served by the app.

Cutout derivatives use macOS `sips` to reduce artwork to 1600px on the longest side, with 240px thumbnails. Regenerate those derivatives and their normalized `openingBounds` metadata with `python3 scripts/prepare-cutouts.py` (requires macOS `sips`). Metadata measures every non-opaque pixel, including antialiasing; `python3 scripts/cutout-bounds.py --check` detects stale bounds. Missing/invalid bounds fail manifest validation visibly. No additional dependencies are needed.

Control icons are vendored from [Lucide](https://github.com/lucide-icons/lucide/tree/main/icons), with no runtime CDN or package dependency. The official ISC license and included Feather/MIT attribution are in `public/icons/LICENSE`. Browser screenshots are written to ignored `screenshots/ui-revamp/`, outside Playwright’s cleared results directory.

## Rendering and lifecycle

One compositor serves reduced-size preview and camera-resolution capture (portrait artwork with a cutout): background → alpha-masked person → rotated props → cutout. `none` bypasses segmentation. There is no countdown: pressing the shutter immediately freezes a full-resolution unmirrored camera snapshot; fresh inference and full-resolution composition consume that exact source with strictly increasing model timestamps. Capture/encoding errors display a retry message and restore live controls. Camera and alpha-mask canvases are each mirrored once; model landmarks are mirrored during placement. Background blur uses downsample/upsample for Safari compatibility.

Inference input is at most 480px on the longest side; distinct camera frames are processed at most 30fps. Review/encoding/sharing pause inference. GPU initialization falls back to CPU, closing partial tasks. Generation tokens invalidate stale startup completions; late camera/model acquisitions are closed. Confidence results close in `finally`.

Three-person cutouts use fixed left/center/right thirds of the mirrored camera, independently scaled without stretching into measured openings. Stand one person in each third; vertical centers follow the artwork. This shrinks faces in both camera orientations without face-tracking jitter. Camera, masks, blur and props share that mapping in preview and export; single/two-person placement and original artwork are unchanged.

## Models / offline provenance

`@mediapipe/tasks-vision` is pinned to **0.10.32**. `npm run assets:wasm` copies its exact SIMD and non-SIMD resolver variants into `public/mediapipe/wasm`; commit these files with any approved version upgrade. Do not mix WASM releases. MediaPipe is Apache-2.0 licensed; upstream: https://github.com/google-ai-edge/mediapipe and https://ai.google.dev/edge/mediapipe/solutions/vision.

The existing self-hosted Google MediaPipe model artifacts are retained:

| File | SHA-256 |
| --- | --- |
| face_landmarker.task | `64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff` |
| selfie_segmenter.tflite | `191ac9529ae506ee0beefa6b2c945a172dab9d07d1e802a290a4e4038226658b` |

Vite PWA precaches shell, JSON catalog, every image, models and WASM. Install from Safari's Share → Add to Home Screen; open once online and allow the offline download to finish. New service workers wait until the old session closes, never interrupting a capture. Fully close/reopen the app to pick up a downloaded update. The offline cache contains application assets only, never photographs.

**Adult latest-version refresh:** tap the empty top-right corner five times within three seconds (a small 48px square, inset from the safe area). Controls do not count; tapping elsewhere resets the sequence. Confirm the native prompt to check for an update, wait for installation/activation, then reload—even if already current. **Any unsaved photo will be lost on reload.** Cancel leaves the app alone. This is a latest-version check, not a guarantee of bypassing every browser/network cache. If offline or an update fails, an adult alert asks you to reconnect and retry; existing offline caches are preserved. No update activates or reloads automatically during a session.

## Deployment and acceptance

The MVP is live at https://xmas-pb.netlify.app. Netlify uses `netlify.toml`: `npm run build`, publish `dist`, HTTPS at the site root. The site is connected to `https://github.com/KaeruCT/xmas-photobooth`.

For a manual deployment, build first and target the site explicitly:

```sh
npm run build
npx netlify-cli deploy --site de67d60a-85af-428d-8977-d3840b593c1a --dir dist --no-build --prod
```

The local `.netlify` link may still point at the separate older `xmas-photobooth` site. The explicit site ID prevents deployment to that site. See `plan.md` for deployment and verification results.

Automated checks cover manifest/files and cutout grouping, portrait dimensions, shared crop geometry and layer ordering, anchors, lifecycle and sharing. Chromium checks use real local models with a synthetic camera and cover cutout selection/None/category switching, full-art pixel checks in preview and capture, offline cutout capture, orientation changes and control reachability. Single/group portrait/landscape screenshots are written to `test-results/`. Run `npm test`, `npm run build`, and `npm run test:browser`. Local sandbox runs may use `PLAYWRIGHT_BROWSERS_PATH=.playwright`. These checks do not prove real-face alignment: physical 1/2/3-person placement behind the face openings remains a release gate.

Manual release gate still required on the physical iPad: portrait/landscape rotation during live preview, encoding and review in Safari and standalone; 1/2/4 faces and tilted heads; fast-moving segmentation; save to Photos from Safari and standalone; offline cold start; preview/saved-photo matching; permission/retry/foreground resume; update-next-launch; Guided Access; kids' unaided session; 20-minute thermal/memory soak. M1 physical performance was accepted by the user; these new-feature checks have **not** been performed.

Tooling was deliberately upgraded to Vite 8 / Vitest 5 / PWA plugin 2, removing the original critical development audit findings. `npm audit` still reports four moderate transitive Workbox/glob/minimatch findings; these are build-time dependencies, not runtime camera dependencies. Do not apply untested forced downgrades.

## Sentry monitors failures without photos

Copy `.env.example` to `.env.local` to enable Sentry for `andres-villarreal/xmas-photobooth`. An empty DSN disables monitoring. The app works offline; reports require a connection. The SDK does not queue reports for later offline delivery.

Sentry samples all errors. Traces, safe logs and Replay use sampling rates of 1 in development and 0.1 in production. Replay masks text and blocks media, canvases and the camera/review area. The app never sends photos, pixels, blobs, landmarks or console output. Reports contain known error diagnostics or generic messages, source locations and bounded runtime context: app state, online status, Safari and standalone mode. Each operation reports at most once per minute. The kiosk has no feedback widget or user identity. Sentry still receives network connection metadata; review the project's retention and access settings before use with children.

Builds use `production` as the environment. `VITE_SENTRY_ENVIRONMENT` and `VITE_SENTRY_RELEASE` override the defaults. The default release combines the Git commit and a hash of the source files. Set `SENTRY_AUTH_TOKEN` only in the build environment to upload source maps. The build targets the project above and removes hidden source maps from `dist`, including builds without a token. The service worker excludes source maps. Never use a `VITE_` prefix for the token.

Run `npm test`, `npm run build`, and `npm run test:browser` for validation.
