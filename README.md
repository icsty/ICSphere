# ICSphere

An academic information portal for RTU Institute of Computer Studies BSIT students.

## Continue on another machine

```powershell
git clone https://github.com/icsty/ICSphere.git
cd ICSphere
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173
```

Use a Node.js version supported by Vite 8 (20.19+ or 22.12+). On other platforms, use `npm` instead of `npm.cmd`. No Python runtime, model installation, or separate scanner process is required.

Create the ignored `.env` locally and obtain authorized configuration privately:

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | `https://crzgazzspwarsbjvtfsl.supabase.co` |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Frontend-safe publishable key for this project |
| `SUPABASE_URL` | Same authorized URL, for the server |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only key for application status and administrator APIs |

Never prefix server secrets with `VITE_`, commit environment files, or create an example environment file. Frontend layout previews can be used without server credentials. Restart Vite after changing configuration.

## Current state

- Dark landing page, official wordmark, responsive navigation, footer, and startup reveal. Titles use Montserrat; body text uses Hanken Grotesk.
- Google OAuth and securely checked account status through the existing Supabase project.
- New applicants open the form scanner directly after Google sign-in. The scanner checks the printed student number against the institutional email.
- Existing pending, approved, rejected, and deactivated applications retain their status screens and administrator review. Student access still requires approval.
- Approved schedules and profiles read saved registration details. Other academic modules retain empty states and need further backend work.

**New COR scans run on-device.** The scanner checks form details for the applicant to review locally. The former form-upload action is disabled.

Historical database migrations were already applied to `crzgazzspwarsbjvtfsl`. Cloning does not require rerunning them. Remote schema, private documents, audit records, and existing application data were preserved during scanner removal. Never reset or add test records to the shared production database automatically.

Hosting remains Vercel. Production deployment remains unfinished. There is no container tooling requirement.

## Authentication and previews

The existing Google OAuth redirect allowlist must permit the exact local origin and production origin. Do not replace the configured provider or create another Supabase project. Google sign-in alone never grants student access.

Development-only previews: `/preview/onboarding`, `/preview/verification`, `/preview/dashboard`, `/preview/schedule`, `/preview/announcements`, `/preview/enrollment`, `/preview/resources`, and `/preview/profile`. They perform no data writes and are rejected in production builds.

## Checks

```powershell
npm.cmd run build
npm.cmd run lint
npm.cmd test
```

Optional: `node tests/browser-registration.mjs` needs Vite and Chrome CDP; its header documents the ports. It uses synthetic data and a mocked API. `node tests/check-client-secrets.mjs` checks built browser assets against the configured server secret without printing it. `npm.cmd run preview` serves static production assets only, without API functions.

See [handoff notes](docs/handoff.md), [registration state](docs/registration-setup.md), and [AGENTS.md](AGENTS.md). The consolidated project documentation describes intended features, not proof that every module is implemented.

## On-device RTU form scanner

Sign in with your RTU Google account. If you have no saved application, the form scanner opens right away. Choose **Take photo** or **Choose photo**, preview the photo, then select **Scan form**. During development, `/preview/onboarding` opens the scanner without credentials. Use HTTPS or localhost so the browser can verify model checksums. The scanner checks the top of the page and expands the scan when the subject table appears incomplete. Compare the result with the preview, edit errors on screen, or scan another photo.

The scanner downloads software and model assets. It keeps the photo and OCR text in memory. The former form-upload endpoint is disabled. Edits stay on the result screen. Existing application records still use their administrator review flow. Client-side validation is a heuristic. Trusted enrollment verification and account activation must use independent server-side evidence.

### Models and runtime

The scanner uses the official `@paddleocr/paddleocr-js` SDK **0.4.2**, its dedicated browser worker, and ONNX Runtime Web WASM **1.24.3**, which matches the runtime in that worker. It uses PaddleX's **paddle3.0.0** release artifacts for **PP-OCRv5_mobile_det** and **PP-OCRv5_mobile_rec**. See `src/lib/scanner/modelAssets.ts` for the exact links, byte counts, and SHA-256 values. The browser verifies both archives, rechecks cached copies, and reuses initialized sessions. Browsers that disable Cache Storage can still scan online.

The preconverted ONNX archives each contain an ONNX graph and its `inference.yml`. The recognition config provides the dictionary in model order. The SDK uses the matching model config for preprocessing, detection, crop rectification, and CTC decoding. For a custom conversion, use Windows-native Paddle2ONNX on the upstream inference model and package `inference.onnx` and its matching `inference.yml` in an uncompressed ustar archive. Update the model identity, URL, size, and SHA-256 together and rerun the browser smoke test.

- [Official browser SDK and archive format](https://www.paddleocr.ai/latest/en/version3.x/inference_deployment/cross_platform/browser.html)
- [Paddle2ONNX](https://github.com/PaddlePaddle/Paddle2ONNX)

### Tuning and verification

Edit `src/lib/scanner/registrationFormRules.ts` to tune anchors, formats, score and review thresholds, row and column clustering, or image quality gates. Grayscale, contrast normalization, and local background removal can be tuned in the rules file. The SDK rectifies individual text crops, and the parser corrects slight row tilt using the OCR polygons. Strong page perspective may require a straight-on retake.

RTU schedule codes use **H = Thursday** and **U = Sunday**. Parsing assumes a readable six-column header. Other RTU form variants, watermarks under varied lighting, and mobile-camera performance need further validation. The form score measures how well the scan matches the rules.

Run `npm test` for synthetic-box fixtures and the decoder contract. With Vite running on port 5179 and Chrome DevTools Protocol on port 9228, run `node tests/browser-registration.mjs` for the browser checks. Set `$env:ICS_TEST_OCR='1'` first to also exercise real inference on a synthetic form.
