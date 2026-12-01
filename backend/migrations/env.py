from alembic import context
from app.store import Base, engine

with engine().begin() as connection:
    connection.exec_driver_sql("CREATE SCHEMA IF NOT EXISTS bns_private")
    context.configure(connection=connection, target_metadata=Base.metadata,
                      version_table_schema="bns_private")
    with context.begin_transaction():
        context.run_migrations()
