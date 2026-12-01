"""Create private legal corpus and case records."""
from alembic import op

revision = "0001"
down_revision = None
branch_labels = depends_on = None


def upgrade():
    op.execute("CREATE SCHEMA IF NOT EXISTS extensions")
    op.execute("CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA extensions")
    for ddl in (
        "CREATE TABLE source (id varchar(64) PRIMARY KEY, name text NOT NULL, edition text NOT NULL, kind text NOT NULL, pages int NOT NULL CHECK (pages > 0))",
        """CREATE TABLE section (id serial PRIMARY KEY, act text NOT NULL CHECK (act IN ('BNS','IPC')),
           number text NOT NULL, title text NOT NULL, body text NOT NULL, start_page int NOT NULL CHECK(start_page>0),
           end_page int NOT NULL CHECK(end_page>=start_page), source_id varchar(64) NOT NULL REFERENCES source, UNIQUE(act,number))""",
        """CREATE TABLE passage (id serial PRIMARY KEY, section_id int NOT NULL REFERENCES section, body text NOT NULL,
           embedding extensions.vector(384) NOT NULL, model text NOT NULL)""",
        "CREATE INDEX ix_passage_section_id ON passage(section_id)",
        """CREATE TABLE mapping (id serial PRIMARY KEY, bns_id int NOT NULL REFERENCES section,
           ipc_number text NOT NULL, relation text NOT NULL, source_id varchar(64) NOT NULL REFERENCES source,
           page int NOT NULL CHECK(page>0), quote text NOT NULL,
           CHECK ((relation='no_direct_equivalent' AND ipc_number='') OR (relation='mapped' AND ipc_number<>'')),
           UNIQUE(bns_id,ipc_number,source_id,page))""",
        "CREATE TABLE incident (id uuid PRIMARY KEY, owner varchar(64) NOT NULL, original text NOT NULL, analysis jsonb NOT NULL)",
        "CREATE TABLE complaint (id uuid PRIMARY KEY, incident_id uuid NOT NULL REFERENCES incident, body text NOT NULL, revision int NOT NULL CHECK(revision>0))",
    ):
        op.execute(ddl)


def downgrade():
    for table in ("complaint", "incident", "mapping", "passage", "section", "source"):
        op.drop_table(table, schema="bns_private")
