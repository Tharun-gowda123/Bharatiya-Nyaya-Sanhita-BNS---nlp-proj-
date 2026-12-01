"""Render the reported narrative verbatim and keep suggestions visibly separate."""
from html import escape
from pathlib import Path
import shutil
import subprocess
from tempfile import TemporaryDirectory
from fastapi import HTTPException
from .config import load_settings


def compose(original, analysis):
    hindi=analysis["incident"]["language"] in {"hi","hinglish"}
    if hindi:
        header="सेवा में,\nथाना प्रभारी\n[पुलिस स्टेशन]\n\nविषय: घटना की शिकायत\n\nमहोदय/महोदया,\n\nमेरे द्वारा बताई गई घटना"
        timeline="घटनाक्रम (मेरे विवरण से उद्धरण)"
        suggestion="एआई द्वारा सुझाए गए प्रावधान (सत्यापन आवश्यक)"
        closing="कृपया मेरी शिकायत की जाँच करें।\n\n[नाम और हस्ताक्षर]\n[दिनांक]"
    else:
        header="To the Station House Officer\n[Police station]\n\nSubject: Complaint regarding the reported incident\n\nSir/Madam,\n\nMy account of the incident"
        timeline="Chronology (quotations from my account)"
        suggestion="AI-suggested provisions for review"
        closing="I request that the reported incident be examined.\n\n[Name and signature]\n[Date]"
    blocks=[header,original]
    events=analysis["incident"]["chronology"]
    if events:
        blocks.append(timeline+"\n"+"\n".join(events))
    if analysis["matches"]:
        blocks.append(suggestion+"\n"+"\n".join(
            "BNS "+m["section"]["number"]+" — "+m["section"]["title"] for m in analysis["matches"]))
    return "\n\n".join([*blocks,closing])


def pdf(body):
    binary=load_settings().pdf_browser or shutil.which("chromium") or shutil.which("google-chrome")
    if not binary or not Path(binary).is_file():
        raise HTTPException(503,"Set PDF_BROWSER to the installed Chrome/Chromium executable")
    with TemporaryDirectory() as folder:
        root=Path(folder)
        source=root/"draft.html"
        target=root/"draft.pdf"
        source.write_text('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><style>@page{size:A4;margin:20mm}body{font:12pt "Nirmala UI","Noto Sans Devanagari",sans-serif;white-space:pre-wrap;overflow-wrap:anywhere}</style><body>'+escape(body)+'</body>',encoding="utf8")
        try:
            subprocess.run([binary,"--headless","--disable-gpu","--disable-background-networking",
                            "--disable-extensions","--no-pdf-header-footer","--user-data-dir="+str(root/"profile"),
                            "--print-to-pdf="+str(target),source.as_uri()],check=True,timeout=35,
                           stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            data=target.read_bytes()
            if not data.startswith(b"%PDF-"):
                raise ValueError()
            return data
        except (OSError,ValueError,subprocess.SubprocessError):
            raise HTTPException(503,"PDF renderer failed to produce a document") from None
