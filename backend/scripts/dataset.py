"""Load reviewed documents and rebuild the BNS search index atomically."""
import argparse
import json
from pathlib import Path

from sqlalchemy import delete, select, text
from sqlalchemy.orm import Session

from app import corpus
from app.intelligence import chunks, encoder, model_tag, vector_literal
from app.store import Mapping, Passage, Section, Source, engine


def load_document(db, path, kind, edition, count):
    key = corpus.sha(path)
    source = db.get(Source, key)
    if source is None:
        source = Source(id=key, name=path.name, edition=edition, kind=kind, pages=count)
        db.add(source)
        db.flush()
    elif (source.kind, source.edition, source.pages) != (kind, edition, count):
        raise ValueError("Source metadata conflicts with an earlier import")
    return source


def save_sections(db, source, records):
    for record in records:
        existing = db.scalar(select(Section).filter_by(act=source.kind, number=record["number"]))
        if existing is None:
            db.add(Section(act=source.kind, source_id=source.id, **record))
        elif existing.source_id != source.id or any(getattr(existing,k)!=v for k,v in record.items()):
            raise ValueError("Conflicting section version. Review before replacing the corpus.")


def save_mapping(db, source, pages, row):
    corpus.check_mapping(row, pages)
    section = db.scalar(select(Section).filter_by(act="BNS", number=row["bns_number"]))
    if section is None:
        raise ValueError("Unknown BNS section")
    current = db.scalars(select(Mapping).filter_by(bns_id=section.id)).all()
    ipc = row["ipc_number"] or ""
    for entry in current:
        if entry.relation != row["relation"]:
            raise ValueError("Mapping conflicts with explicit equivalence status")
        if (entry.source_id,entry.page,entry.ipc_number)==(source.id,row["page"],ipc):
            if entry.quote != row["quote"]:
                raise ValueError("Mapping quotation conflict")
            return
    db.add(Mapping(bns_id=section.id, ipc_number=ipc, relation=row["relation"], source_id=source.id,
                   page=row["page"], quote=row["quote"]))


def reviewed(db, pdf, manifest):
    data = json.loads(manifest.read_text(encoding="utf8"))
    if data["sha256"]!=corpus.sha(pdf) or not data["reviewer"].strip() or not data["edition"].strip():
        raise ValueError("Reviewed manifest and matching source checksum required")
    kind = data["kind"]
    if kind not in {"BNS","IPC","mapping"} or not data["records"]:
        raise ValueError("Expected section or mapping records")
    pages = corpus.extract(pdf)
    for key, value in data.get("reviewed_ocr", {}).items():
        n = int(key)
        if n not in pages or pages[n].strip() or not value.strip():
            raise ValueError("Reviewed OCR requires an unreadable source page")
        pages[n] = value
    source = load_document(db,pdf,kind,data["edition"],len(pages))
    if kind=="mapping":
        if data.get("official_mapping_verified") is not True:
            raise ValueError("Operator verification of official mapping source required")
        for row in data["records"]:
            save_mapping(db,source,pages,row)
    else:
        save_sections(db,source,corpus.read_sections(pages,data["records"]))


def index(db):
    tag = model_tag()
    model = encoder(tag)
    rows = db.scalars(select(Section).filter_by(act="BNS").order_by(Section.id)).all()
    if not rows:
        raise ValueError("Load BNS sections before indexing")
    db.execute(delete(Passage))
    for row in rows:
        parts = list(chunks(row.body,model))
        for part, vector in zip(parts,model.encode(parts,normalize_embeddings=True),strict=True):
            db.add(Passage(section_id=row.id,model=tag,body=part,embedding=vector_literal(vector)))
        db.flush()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="action",required=True)
    for name in ("check-bundle","load-bns","index"):
        sub.add_parser(name)
    for name, arg in (("extract","output"),("import-reviewed","manifest")):
        command = sub.add_parser(name)
        command.add_argument("pdf",type=Path)
        command.add_argument(arg,type=Path)
    args = parser.parse_args()
    if args.action=="extract":
        pages = corpus.extract(args.pdf)
        with args.output.open("x", encoding="utf8") as out:
            json.dump(pages,out,ensure_ascii=False,indent=1)
        print("Pages requiring OCR or review:",[p for p,t in pages.items() if not t.strip()])
        return
    if args.action=="check-bundle":
        print(len(corpus.bundled()),"BNS section records")
        return
    with Session(engine()) as db, db.begin():
        db.execute(text("SELECT pg_advisory_xact_lock(53831997)"))
        if args.action=="load-bns":
            source = load_document(db,corpus.BUNDLE/"a202345.pdf","BNS","As on 6 October 2025",112)
            save_sections(db,source,corpus.bundled())
        elif args.action=="import-reviewed":
            reviewed(db,args.pdf,args.manifest)
        else:
            index(db)


if __name__=="__main__":
    main()
