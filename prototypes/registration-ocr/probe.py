"""Local-only synthetic-document probe. Never imports portal credentials."""
import argparse
import importlib.metadata
import json
from pathlib import Path
import re
import sys
import time


def evidence(pages):
    lines = []
    for page in pages:
        result = page.get('res', page)
        texts, scores = result.get('rec_texts', []), result.get('rec_scores', [])
        for index, text in enumerate(texts):
            lines.append({'text': text, 'confidence': float(scores[index]) if index < len(scores) else 0})
    trusted = '\n'.join(line['text'] for line in lines if line['confidence'] >= .9)
    numbers = sorted(set(re.findall(r'\b202\d-\d{6}\b', trusted)))
    program = re.search(r'\bBSINFOTECH\b', trusted, re.I)
    # These are evidence hints, never an eligibility or approval decision.
    readable = len(numbers) == 1 and bool(program)
    return {'outcome': 'readable_evidence' if readable else 'manual_review_required',
            'studentNumber': numbers[0] if len(numbers) == 1 else None,
            'program': 'BSINFOTECH' if program else None,
            'academic': None, 'gaps': ['Academic table extraction is not validated',
                                      'Identity and eligibility require administrator verification'],
            'lines': lines}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('document', type=Path)
    parser.add_argument('--synthetic', action='store_true', required=True,
                        help='Confirm this contains synthetic records only')
    args = parser.parse_args()
    path = args.document.resolve()
    if not path.is_file() or path.stat().st_size > 3145728:
        print(json.dumps({'outcome': 'invalid_file', 'reason': 'Missing file or exceeds 3 MB'}))
        return 2
    header = path.read_bytes()[:8]
    valid = ((path.suffix.lower() == '.png' and header == b'\x89PNG\r\n\x1a\n') or
             (path.suffix.lower() in ('.jpg', '.jpeg') and header.startswith(b'\xff\xd8\xff')) or
             (path.suffix.lower() == '.pdf' and header.startswith(b'%PDF-')))
    if not valid:
        print(json.dumps({'outcome': 'invalid_file', 'reason': 'Unsupported file signature'}))
        return 2
    started = time.perf_counter()
    try:
        from paddleocr import PaddleOCR
        processor = PaddleOCR(device='cpu', ocr_version='PP-OCRv5',
                             use_doc_orientation_classify=False, use_doc_unwarping=False,
                             use_textline_orientation=False)
        initialized = time.perf_counter()
        pages = []
        for result in processor.predict(str(path)):
            pages.append(result.json)
            if len(pages) > 3:
                raise ValueError('Prototype supports at most three pages')
        report = evidence(pages)
        report['raw'] = pages
        report['metrics'] = {'initializationSeconds': initialized - started,
                             'processingSeconds': time.perf_counter() - initialized,
                             'python': sys.version.split()[0],
                             'packages': {name: importlib.metadata.version(name)
                                          for name in ('paddleocr', 'paddlepaddle')}}
        print(json.dumps(report, ensure_ascii=False))
        return 0
    except Exception as failure:
        # Do not expose document paths, dependency logs, or arbitrary exception text.
        print(json.dumps({'outcome': 'manual_review_required',
                          'errorType': type(failure).__name__,
                          'reason': 'OCR unavailable or document could not be processed'}))
        return 1


if __name__ == '__main__':
    raise SystemExit(main())
