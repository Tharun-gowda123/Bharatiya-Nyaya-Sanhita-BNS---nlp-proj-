import json
import os
import unittest
import numpy as np
from types import SimpleNamespace
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql
from sqlalchemy.schema import CreateTable

from app import corpus, intelligence, letters
from app.contracts import Assessment, Facts
from app.main import app
from app.store import Base, Complaint, Incident, Section, Source, session


class BackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.records = corpus.bundled()
        cls.rows = [Section(id=i,act="BNS",source_id=corpus.PDF_HASH,**r)
                    for i,r in enumerate(cls.records,1)]
        cls.source = Source(id=corpus.PDF_HASH,name="a202345.pdf",edition="As on 6 October 2025",
                            pages=112,kind="BNS")

    def setUp(self):
        self.client = TestClient(app)
        self.addCleanup(self.client.close)

    def test_routes_and_docs(self):
        self.assertEqual(self.client.get("/health").json(),{"status":"ok"})
        self.assertIn("SwaggerUIBundle",self.client.get("/docs").text)
        paths=self.client.get("/openapi.json").json()["paths"]
        self.assertEqual(sum(len(v) for v in paths.values()),10)
        self.assertIn("application/pdf",paths["/api/v1/complaints/{complaint_id}/pdf"]["get"]["responses"]["200"]["content"])

    def test_corpus_boundaries(self):
        self.assertEqual([r["number"] for r in self.records],list(map(str,range(1,359))))
        self.assertEqual((self.records[0]["start_page"],self.records[-1]["end_page"]),(16,111))
        self.assertEqual(self.records[302]["title"],"Theft")
        self.assertFalse(any("STATEMENT OF OBJECTS AND REASONS" in r["body"] for r in self.records))
        self.assertFalse(any(r["body"].splitlines()[-1].lstrip().startswith("Of ") and
                             r["body"].splitlines()[-1].startswith(" "*20) for r in self.records))

    def test_invalid_incident(self):
        for payload in ({"description":" " * 12},{"description":"missing","extra":True}):
            self.assertEqual(self.client.post("/api/v1/incidents/analyze",json=payload).status_code,422)

    def test_missing_services(self):
        with patch.dict(os.environ,{"DATABASE_URL":"","LLM_API_KEY":""}):
            self.assertEqual(self.client.get("/api/v1/legal/sections").status_code,503)
            self.assertEqual(self.client.post("/api/v1/incidents/analyze",json={"description":"My phone disappeared."}).status_code,503)

    def test_cors(self):
        r=self.client.options("/api/v1/complaints/generate",headers={
            "Origin":"http://localhost:5173","Access-Control-Request-Method":"POST",
            "Access-Control-Request-Headers":"Authorization,Content-Type"})
        self.assertEqual(r.status_code,200)

    def test_pg_models(self):
        self.assertEqual(len(Base.metadata.sorted_tables),6)
        ddl=" ".join(str(CreateTable(t).compile(dialect=postgresql.dialect())) for t in Base.metadata.sorted_tables)
        self.assertIn("extensions.vector(384)",ddl)
        self.assertIn("JSONB",ddl)

    def test_rank_cap_and_grounding(self):
        narrative="Someone took my phone without permission."
        rows=[(r,r.body) for r in self.rows[300:305]]
        # Mechanical ordering test; fixtures do not assert legal applicability.
        evidence=[dict(section_id=r.id,condition_quote=r.body.strip()[:30],incident_quote=narrative,
                       explanation="Review this quotation.",status="supported") for r,_ in rows]
        evidence[0]["status"]="contradicted"
        ordered=intelligence.rank(narrative,rows,Assessment(evidence=evidence))
        self.assertEqual([x[3].id for x in ordered],[r.id for r,_ in rows[1:4]])
        evidence[1]["incident_quote"]="not in complaint"
        with self.assertRaises(HTTPException):
            intelligence.rank(narrative,rows,Assessment(evidence=evidence))

    def test_missing_mapping(self):
        db=MagicMock()
        db.scalars.return_value.all.return_value=[]
        self.assertEqual(corpus.links(db,303),{"entries":[],"status":"source_unavailable"})
        with self.assertRaises(ValueError):
            corpus.check_mapping({"bns_number":"303","ipc_number":None,"relation":"no_direct_equivalent",
                                  "page":1,"quote":"303"}, {1:"303"})

    def test_retrieval_adapter(self):
        model=MagicMock()
        model.max_seq_length=128
        model.tokenizer.return_value={"offset_mapping":[(0,2),(3,8)]}
        model.encode.return_value=np.ones((2,384))
        db=MagicMock()
        db.execute.return_value.all.return_value=[(303,self.rows[302].body)]
        db.get.return_value=self.rows[302]
        with patch.object(intelligence,"encoder",return_value=model),patch.object(intelligence,"model_tag",return_value="test-index"):
            matches=intelligence.candidates(db,"My phone disappeared.",SimpleNamespace(keywords=["phone"]))
        self.assertEqual(matches[0][0].number,"303")
        query,params=db.execute.call_args.args
        self.assertIn("DISTINCT ON (section_id)",str(query))
        self.assertIn("OPERATOR(extensions.<=>)",str(query))
        self.assertEqual(len(json.loads(params["vector"])),384)

    def test_page_footnote(self):
        for n in (1,106):
            note=corpus.source_notes(self.rows[n-1])[0]
            self.assertEqual(note["page"],16)
            self.assertIn("sub-section (2) of section 106",note["text"])
        self.assertEqual(corpus.source_notes(self.rows[302]),[])

    def test_multilingual_provider_contract(self):
        for lang,original in [("hi","मेरा फोन बस में किसी ने ले लिया।"),("hinglish","Bus mein mera phone kisi ne le liya.")]:
            output=Facts(language=lang,summary=original,facts=[original],entities=[],chronology=[original],keywords=["phone"],categories=[])
            response=MagicMock()
            response.json.return_value={"choices":[{"message":{"content":output.model_dump_json()}}]}
            with patch.dict(os.environ,{"LLM_API_KEY":"test","LLM_MODEL":"contract-test"}),patch("app.intelligence.httpx.post",return_value=response):
                result=intelligence.facts_for(original)
            self.assertEqual(result.language,lang)
            letter=letters.compose(original,{"incident":result.model_dump(),"matches":[]})
            self.assertIn(original,letter)
            self.assertIn("थाना प्रभारी",letter)

    def test_api_workflow_with_isolated_dependencies(self):
        narrative="On the bus someone took my phone without my permission."
        db=MagicMock()
        saved={}
        def insert(row):
            row.id=uuid4()
            if isinstance(row,Complaint):
                row.revision=1
            saved[type(row)]=row
        db.add.side_effect=insert
        db.get.side_effect=lambda model,key: self.source if model is Source else (
            self.rows[302] if model is Section else saved.get(model))
        db.scalar.side_effect=lambda stmt:saved.get(Complaint)
        db.scalars.return_value.all.return_value=[]
        app.dependency_overrides[session]=lambda:db
        self.addCleanup(app.dependency_overrides.pop,session)
        row=self.rows[302]
        facts=Facts(language="en",summary=narrative,facts=[narrative],entities=[],chronology=[narrative],
                    keywords=["phone"],categories=[])
        judgment=Assessment(evidence=[dict(section_id=row.id,condition_quote=row.body.strip()[:40],
                      incident_quote=narrative,status="supported",explanation="The reported taking warrants review.")])
        with patch.object(intelligence,"generate",side_effect=[facts,judgment]),patch.object(
                intelligence,"candidates",return_value=[(row,row.body)]):
            res=self.client.post("/api/v1/incidents/analyze",json={"description":narrative})
        self.assertEqual(res.status_code,201,res.text)
        new=res.json()
        match=new["analysis"]["matches"][0]
        self.assertTrue(new["analysis"]["uncertain"])
        self.assertEqual(match["section"]["original_text"],row.body)
        self.assertEqual(match["ipc_mapping"]["status"],"source_unavailable")
        headers={"Authorization":"Bearer "+new["access_token"]}
        incident="/api/v1/incidents/"+new["id"]
        self.assertEqual(self.client.get(incident).status_code,401)
        self.assertEqual(self.client.get(incident,headers={"Authorization":"Bearer wrong"}).status_code,404)
        self.assertEqual(self.client.get(incident,headers=headers).json()["original"],narrative)
        self.assertEqual(self.client.get("/api/v1/legal/sections/303").json()["source"]["sha256"],corpus.PDF_HASH)
        self.assertEqual(self.client.get("/api/v1/legal/sections/303/ipc-mapping").json()["status"],"source_unavailable")
        draft=self.client.post("/api/v1/complaints/generate",headers=headers,json={"incident_id":new["id"]})
        self.assertEqual(draft.status_code,201,draft.text)
        path="/api/v1/complaints/"+draft.json()["id"]
        self.assertIn(narrative,self.client.get(path,headers=headers).json()["body"])
        edit={"revision":1,"body":"I wish to add that the bus was crowded."}
        self.assertEqual(self.client.put(path,headers=headers,json=edit).json()["revision"],2)
        self.assertEqual(self.client.put(path,headers=headers,json=edit).status_code,409)
        with patch.dict(os.environ,{"PDF_BROWSER":"missing-renderer"}):
            self.assertEqual(self.client.get(path+"/pdf",headers=headers).status_code,503)
