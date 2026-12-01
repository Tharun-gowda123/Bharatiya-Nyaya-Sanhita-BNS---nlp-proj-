from app.store import engine
from sqlalchemy import text

with engine().connect() as c:
    rows = c.execute(text(
        "SELECT column_name FROM information_schema.columns "
        "WHERE table_name='section' ORDER BY ordinal_position"
    )).fetchall()
    print(rows)