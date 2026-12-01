import hmac
import secrets
from typing import Annotated, Literal
from uuid import UUID
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session
from . import corpus, intelligence, letters
from .contracts import Draft, Edit, Generate, IncidentInput, IncidentView, Links, NewIncident, Provision
from .store import Complaint, Incident, Section, digest, session

router=APIRouter(prefix="/api/v1")
DB=Annotated[Session,Depends(session)]
Token=Annotated[HTTPAuthorizationCredentials | None,Depends(HTTPBearer(auto_error=False))]


def private_incident(db, key, auth):
    if not auth:
        raise HTTPException(401,"Incident access token required",headers={"WWW-Authenticate":"Bearer"})
    row=db.get(Incident,key)
    if row is None or not hmac.compare_digest(row.owner,digest(auth.credentials)):
        raise HTTPException(404,"Incident unavailable")
    return row


def private_draft(db,key,auth,lock=False):
    if not auth:
        raise HTTPException(401,"Incident access token required")
    query=select(Complaint).join(Incident).where(Complaint.id==key,Incident.owner==digest(auth.credentials))
    row=db.scalar(query.with_for_update(of=Complaint) if lock else query)
    if row is None:
        raise HTTPException(404,"Complaint unavailable")
    return row


def draft_view(row):
    return dict(id=row.id,incident_id=row.incident_id,body=row.body,revision=row.revision)


@router.post("/incidents/analyze",response_model=NewIncident,status_code=201,tags=["Incidents"])
def submit(payload: IncidentInput, db:DB, response:Response):
    analysis=intelligence.analyze(db,payload.description)
    token=secrets.token_urlsafe(32)
    row=Incident(owner=digest(token),original=payload.description,analysis=analysis)
    db.add(row)
    db.flush()
    result=NewIncident(id=row.id,original=row.original,analysis=analysis,access_token=token)
    db.commit()
    response.headers["Cache-Control"]="no-store"
    return result


@router.get("/incidents/{incident_id}",response_model=IncidentView,tags=["Incidents"])
def get_incident(incident_id:UUID, db:DB, auth:Token):
    row=private_incident(db,incident_id,auth)
    return dict(id=row.id,original=row.original,analysis=row.analysis)


@router.get("/legal/sections",response_model=list[Provision],tags=["Legal"])
def sections(db:DB,act:Literal["BNS","IPC"]="BNS",limit:int=Query(20,ge=1,le=100),offset:int=Query(0,ge=0)):
    rows=db.scalars(select(Section).where(Section.act==act).order_by(Section.id).limit(limit).offset(offset))
    return [corpus.provision(db,r) for r in rows]


@router.get("/legal/sections/{section_id}",response_model=Provision,tags=["Legal"])
def section(section_id:int,db:DB):
    row=db.get(Section,section_id)
    if row is None:
        raise HTTPException(404,"Section unavailable")
    return corpus.provision(db,row)


@router.get("/legal/sections/{section_id}/ipc-mapping",response_model=Links,tags=["Legal"])
def mapping(section_id:int,db:DB):
    row=db.get(Section,section_id)
    if row is None or row.act!="BNS":
        raise HTTPException(404,"BNS section unavailable")
    return corpus.links(db,section_id)


@router.post("/complaints/generate",response_model=Draft,status_code=201,tags=["Complaints"])
def generate(payload:Generate,db:DB,auth:Token):
    incident=private_incident(db,payload.incident_id,auth)
    row=Complaint(incident_id=incident.id,body=letters.compose(incident.original,incident.analysis))
    db.add(row)
    db.flush()
    result=draft_view(row)
    db.commit()
    return result


@router.get("/complaints/{complaint_id}",response_model=Draft,tags=["Complaints"])
def complaint(complaint_id:UUID,db:DB,auth:Token):
    return draft_view(private_draft(db,complaint_id,auth))


@router.put("/complaints/{complaint_id}",response_model=Draft,tags=["Complaints"])
def edit(complaint_id:UUID,payload:Edit,db:DB,auth:Token):
    row=private_draft(db,complaint_id,auth,lock=True)
    if row.revision!=payload.revision:
        raise HTTPException(409,"Draft changed; reload its current revision")
    row.body=payload.body
    row.revision+=1
    result=draft_view(row)
    db.commit()
    return result


@router.get("/complaints/{complaint_id}/pdf",response_class=Response,
            responses={200:{"content":{"application/pdf":{}}}},tags=["Complaints"])
def export(complaint_id:UUID,db:DB,auth:Token):
    data=letters.pdf(private_draft(db,complaint_id,auth).body)
    return Response(data,media_type="application/pdf",headers={"Content-Disposition":'attachment; filename="complaint.pdf"',
                                                            "Cache-Control":"no-store"})
