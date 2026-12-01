"""Source-bound section spans, quotations and IPC crosswalks."""
import hashlib
import json
import re
from functools import lru_cache
from pathlib import Path
from sqlalchemy import select
from .store import Mapping, Section, Source

BUNDLE = Path(__file__).resolve().parents[1] / "data" / "bns"
PDF_HASH = "ff92dcc72778944011807644b6033b1140ddbe6d7e9f82ac32fd419dae03aa86"


def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def normalized(value):
    return " ".join(value.split())


def read_sections(pages, records):
    seen = set()
    previous = (0, 0)
    for row in records:
        number, title = row["number"], row["title"]
        if number in seen or not re.fullmatch(r"\d+[A-Z]*", number) or not title.strip():
            raise ValueError("Invalid or duplicate section identifier")
        spans = row["spans"]
        parts = []
        for page, start, end in spans:
            if ((page, start) < previous or not 0 <= start < end <= len(pages[page])):
                raise ValueError(f"Invalid or overlapping page span for {number}")
            parts.append(pages[page][start:end])
            previous = page, end
        body = "\n".join(parts)
        if not re.match(re.escape(number) + r"\s*\.", body.lstrip()) or normalized(title) not in normalized(body):
            raise ValueError(f"Heading does not match source for {number}")
        seen.add(number)
        yield dict(number=number, title=title, body=body,
                   start_page=spans[0][0], end_page=spans[-1][0])


def bundled():
    pdf = BUNDLE / "a202345.pdf"
    if sha(pdf) != PDF_HASH:
        raise ValueError("Bundled PDF checksum mismatch")
    manifest = json.loads((BUNDLE / "checksums.json").read_text())
    for name, expected in manifest.items():
        if sha(BUNDLE / name) != expected:
            raise ValueError(f"Changed extraction file: {name}")
    pages = {}
    for path in sorted(BUNDLE.glob("pages-*.json")):
        pages.update({int(k): v for k, v in json.loads(path.read_text(encoding="utf8")).items()})
    rows = list(read_sections(pages, json.loads((BUNDLE / "sections.json").read_text(encoding="utf8"))))
    if list(pages) != list(range(1,113)) or [r["number"] for r in rows] != list(map(str,range(1,359))):
        raise ValueError("Incomplete BNS extraction")
    return rows


def extract(pdf):
    from pypdf import PdfReader
    reader = PdfReader(pdf, strict=False)
    pages = {}
    for number, page in enumerate(reader.pages, 1):
        try:
            pages[number] = page.extract_text(extraction_mode="layout") or ""
        except Exception as error:
            raise ValueError(f"Cannot extract page {number}. Review the source.") from error
    return pages


def citation(src, first, last):
    return dict(sha256=src.id, document=src.name, edition=src.edition, start_page=first, end_page=last)


def provision(db, row):
    return dict(id=row.id, act=row.act, number=row.number, title=row.title, original_text=row.body,
                source_notes=source_notes(row),
                source=citation(db.get(Source,row.source_id),row.start_page,row.end_page))


@lru_cache(maxsize=1)
def commencement_note():
    page = json.loads((BUNDLE / "pages-013.json").read_text(encoding="utf8"))["16"]
    start = page.index("1. 1st day of July")
    return re.sub(r"\s+16\s*$", "", page[start:])


def source_notes(row):
    if row.source_id == PDF_HASH and row.number in {"1","106"}:
        return [{"page":16,"text":commencement_note()}]
    return []


def links(db, section_id):
    rows = db.scalars(select(Mapping).where(Mapping.bns_id==section_id).order_by(Mapping.id)).all()
    entries = [dict(ipc_number=r.ipc_number or None,relation=r.relation,quote=r.quote,
                    source=citation(db.get(Source,r.source_id),r.page,r.page)) for r in rows]
    return dict(status=rows[0].relation if rows else "source_unavailable",entries=entries)


def check_mapping(row, pages):
    page, quote = row["page"], row["quote"]
    if not quote.strip() or quote not in pages.get(page,""):
        raise ValueError("Mapping quotation must be an exact span of the cited PDF page")
    bns, ipc = row["bns_number"], row["ipc_number"]
    for value in [bns] + ([ipc] if ipc else []):
        if not re.fullmatch(r"\d+[A-Z]*",value) or not re.search(r"(?<!\w)"+re.escape(value)+r"(?!\w)",quote):
            raise ValueError("Section identifier missing from mapping quotation")
    if row["relation"] != ("mapped" if ipc else "no_direct_equivalent"):
        raise ValueError("Mapping relation inconsistent with IPC identifier")
    if not ipc and not row.get("unmapped_marker"):
        raise ValueError("Explicit table marker required for an unmapped entry")
    if not ipc and row["unmapped_marker"] not in quote:
        raise ValueError("Unmapped marker missing from source quotation")
