# Registration OCR feasibility probe

## Status: local setup complete / OCR recognition untested / not approved for production

The current local environment is WSL2 Ubuntu with Python 3.12.16 installed using
`uv` and an isolated virtual environment at `~/.venvs/icsphere-ocr`. PaddlePaddle
3.2.0 and PaddleOCR 3.2.0 were installed successfully, and the missing Linux
dependency `libgomp1` was installed. Imports of both `paddle` and `paddleocr`
succeeded, and the existing unit tests passed (2/2).

These checks validate setup and evidence-processing unit tests only. Actual document
recognition, model initialization/inference, recognition accuracy, memory, model size,
PDF rendering, and Vercel deployment remain **untested**. This is a prototype scaffold,
not a completed feasibility demonstration. No Vercel deployment or database changes
were performed.

The portal API still rejects new submissions. The prototype has no HTTP endpoint,
Supabase access, authentication tokens, or approval capability. Do not place it under
the root `api` directory or expose it publicly.

## WSL2 Ubuntu setup and verification

Run these commands in a WSL2 Ubuntu shell, not Windows PowerShell. With `uv`
already installed, the setup can be reproduced with:

```bash
uv python install 3.12.16
uv venv --python 3.12.16 ~/.venvs/icsphere-ocr
sudo apt-get update
sudo apt-get install -y libgomp1
```

The environment already exists on the current machine. Activate it in each new
shell and change to this prototype directory before installing or running checks:

```bash
source ~/.venvs/icsphere-ocr/bin/activate
cd /mnt/c/Users/Angel/Desktop/icsphere/prototypes/registration-ocr
uv pip install -r requirements.txt
python --version
python -c "import paddle, paddleocr; print('paddle and paddleocr imports succeeded')"
python -m unittest test_probe.py
```

Expect Python 3.12.16, a successful import message, and two passing unit tests.
Requirements are pinned versions, not a verified dependency lock. The unit tests
exercise evidence handling with supplied text; they do not run OCR recognition.

## Run the synthetic OCR probe when a document is available

Once a generated document containing only fictitious records is available, activate
the environment and use this directory as above. Replace `synthetic-form.png` with
the local synthetic document's path:

```bash
python probe.py synthetic-form.png --synthetic
```

This recognition step has not yet been tested. Inspect the report and compare
recognized values with the synthetic document's expected fields; a successful
command alone does not establish recognition accuracy or production readiness.

Model initialization may download public model files. Use only generated forms
with fictitious names and numbers: never real registration documents. Output
contains OCR text; keep reports local. Run under an external process timeout and
memory cap when testing corrupt files or PDFs: the three-page output limit is not
a decoder resource limit. The initial model download and dependency messages may
appear alongside output; stdout is not yet a stable HTTP response contract.

The probe validates signatures and the existing 3 MB file limit, runs CPU PP-OCRv5,
and reports raw page data, text confidence, unique student-number evidence, program
evidence, initialization and inference timings. A 0.9 confidence threshold is an
experimental filter, not calibrated accuracy. Non-BSIT text remains visible in raw
evidence; it is never an automatic rejection. Academic table extraction is explicitly
missing rather than fabricated. All outcomes require administrator verification.

## Evaluation required before a hosting decision

Create synthetic clear, blurred, cropped, rotated, blank, incomplete and non-BSIT
forms; test JPEG, PNG, image PDFs and multi-page PDFs, corrupt data, unsupported
signatures and oversized files. Record expected fields and compare exact recognized
values. Table extraction needs its own implementation and realistic layout tests.

Run cold and warm inference repeatedly on Linux matching Vercel's Python runtime.
Measure peak process-tree memory externally, installed dependencies plus model-cache
bytes, PDF page/pixel limits, initialization time and per-document latency. Save a
dependency freeze with results. Local Windows measurements alone cannot establish
Vercel compatibility.

Prepare a separate, authenticated synthetic-only preview deployment only after these
checks. Keep root `vercel.json` unchanged until then. Its existing 60-second Node
function setting does not establish Python OCR limits. Check the actual account's
free-plan packaging, memory, duration and usage quotas; do not enable paid upgrades.
Document model packaging and writable-cache behavior. No hosted success claim is
justified until the preview builds and completes cold and warm requests.

Official references:
- https://www.paddleocr.ai/main/en/quick_start.html
- https://vercel.com/docs/functions/limitations

## Later registration integration

Inspect only authorized Supabase project `crzgazzspwarsbjvtfsl` before drafting SQL.
Historical `registration_submit` requires a passed screening and BSINFOTECH evidence.
A separately reviewed forward migration must represent manual-review cases honestly;
never manufacture a passed screening. Existing academic validation requires at least
one subject, so incomplete extraction also needs an explicit review/data-entry path.
Preserve original evidence, existing applications, version checks and administrator
approval as the only activation mechanism. Applying SQL requires separate approval.
