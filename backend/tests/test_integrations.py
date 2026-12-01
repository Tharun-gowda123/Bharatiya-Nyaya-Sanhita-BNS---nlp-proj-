"""Opt-in checks using real providers and a dedicated fresh PostgreSQL test database."""
import os
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app import corpus, intelligence, letters
from app.config import load_settings
from app.main import app
from app.store import Section, engine
from scripts.dataset import load_document, save_sections, index


class IntegrationTests(unittest.TestCase):
    @unittest.skipUnless(os.getenv("TEST_PDF_BROWSER"),"Set TEST_PDF_BROWSER to a working Chrome binary")
    def test_real_pdf(self):
        with patch.dict(os.environ,{"PDF_BROWSER":os.environ["TEST_PDF_BROWSER"]}):
            data=letters.pdf("मेरी शिकायत\nMy phone was taken on the bus.\n"*25)
        self.assertTrue(data.startswith(b"%PDF-"))
        self.assertIn(b"%%EOF",data[-64:])

    @unittest.skipUnless(os.getenv("TEST_EMBEDDINGS"),"Set TEST_EMBEDDINGS=1 and EMBEDDING_REVISION; model required")
    def test_real_multilingual_semantic_retrieval(self):
        model=intelligence.encoder(intelligence.model_tag())
        rows=corpus.bundled()
        chosen=[rows[i-1] for i in (303,356,1)]
        vectors=model.encode([r["title"]+" "+r["body"][:500] for r in chosen],normalize_embeddings=True)
        for query in ("Someone took my phone without my permission.","किसी ने बिना अनुमति मेरा फोन ले लिया।"):
            q=model.encode(query,normalize_embeddings=True)
            self.assertEqual(chosen[int((vectors@q).argmax())]["number"],"303")

    @unittest.skipUnless(os.getenv("TEST_DATABASE_URL"),"Set TEST_DATABASE_URL to a fresh disposable PostgreSQL database with pgvector")
    def test_migration_and_database(self):
        from alembic import command
        from alembic.config import Config
        with patch.dict(os.environ,{"DATABASE_URL":os.environ["TEST_DATABASE_URL"]}):
            engine.cache_clear()
            try:
                with engine().connect() as conn:
                    self.assertIsNone(conn.scalar(text("select to_regnamespace('bns_private')")),
                                      "Use a fresh test database; this test leaves its schema for inspection")
                config=Config(str(Path(__file__).resolve().parents[1]/"alembic.ini"))
                command.upgrade(config,"head")
                command.upgrade(config,"head")
                with Session(engine()) as db, db.begin():
                    src=load_document(db,corpus.BUNDLE/"a202345.pdf","BNS","As on 6 October 2025",112)
                    for _ in range(2):
                        save_sections(db,src,corpus.bundled())
                    self.assertEqual(db.scalar(select(func.count()).select_from(Section)),358)
                with TestClient(app) as client:
                    records=client.get("/api/v1/legal/sections",params={"limit":1}).json()
                    section_id=records[0]["id"]
                    self.assertEqual(records[0]["source_notes"][0]["page"],16)
                    self.assertEqual(client.get(f"/api/v1/legal/sections/{section_id}/ipc-mapping").json()["status"],
                                     "source_unavailable")
                    if os.getenv("TEST_LIVE_WORKFLOW")=="1":
                        with Session(engine()) as db, db.begin():
                            index(db)
                        for narrative in ("Someone took my phone from my bag without my permission.",
                                          "बस में किसी ने मेरी जेब से मेरा फोन ले लिया।",
                                          "Bus mein kisi ne bina permission mera phone le liya."):
                            result=client.post("/api/v1/incidents/analyze",json={"description":narrative})
                            self.assertEqual(result.status_code,201,result.text)
                            value=result.json()
                            self.assertEqual(value["original"],narrative)
                            self.assertLessEqual(len(value["analysis"]["matches"]),3)
                            self.assertTrue(value["analysis"]["matches"] or value["analysis"]["uncertain"])
                            auth={"Authorization":"Bearer "+value["access_token"]}
                            draft=client.post("/api/v1/complaints/generate",json={"incident_id":value["id"]},headers=auth)
                            self.assertEqual(draft.status_code,201,draft.text)
                            url="/api/v1/complaints/"+draft.json()["id"]
                            edit=client.put(url,headers=auth,json={"body":narrative,"revision":1})
                            self.assertEqual(edit.json()["revision"],2)
                            pdf=client.get(url+"/pdf",headers=auth)
                            self.assertTrue(pdf.content.startswith(b"%PDF-"),pdf.status_code)
            finally:
                engine().dispose()
                engine.cache_clear()
