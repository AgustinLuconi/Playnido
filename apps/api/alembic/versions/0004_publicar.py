"""publicar

Revision ID: 0004
Revises: 0003
Create Date: 2026-12-24 18:28:50.988469
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "rate_hits",
        sa.Column("id", sa.BigInteger(), nullable=False),
        sa.Column("key", sa.String(length=100), nullable=False),
        sa.Column(
            "at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_rate_hits_key_at", "rate_hits", ["key", "at"], unique=False)
    op.create_table(
        "follows",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("channel_id", sa.Uuid(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint("user_id <> channel_id", name="ck_follows_not_self"),
        sa.ForeignKeyConstraint(["channel_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "channel_id"),
    )
    op.create_index(op.f("ix_follows_channel_id"), "follows", ["channel_id"], unique=False)
    op.create_table(
        "claims",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=True),
        sa.Column("uploader_id", sa.Uuid(), nullable=True),
        sa.Column("item_title", sa.String(length=200), nullable=False),
        sa.Column("claimant_name", sa.String(length=200), nullable=False),
        sa.Column("claimant_email", sa.String(length=254), nullable=False),
        sa.Column("work", sa.String(length=2000), nullable=False),
        sa.Column("work_url", sa.String(length=500), nullable=True),
        sa.Column(
            "status",
            sa.Enum(
                "open",
                "rejected",
                "removed",
                "answered",
                "restored",
                name="claim_status",
                native_enum=False,
                create_constraint=True,
                length=20,
            ),
            nullable=False,
        ),
        sa.Column("answer", sa.String(length=2000), nullable=True),
        sa.Column("answered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("resolved_by", sa.Uuid(), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["item_id"], ["media_items.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resolved_by"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["uploader_id"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(op.f("ix_claims_item_id"), "claims", ["item_id"], unique=False)
    op.create_index("ix_claims_uploader_status", "claims", ["uploader_id", "status"], unique=False)
    op.create_table(
        "reports",
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("reporter_id", sa.Uuid(), nullable=True),
        sa.Column(
            "reason",
            sa.Enum(
                "sexual",
                "violence",
                "hate",
                "minors",
                "spam",
                "other",
                name="report_reason",
                native_enum=False,
                create_constraint=True,
                length=20,
            ),
            nullable=False,
        ),
        sa.Column("details", sa.String(length=1000), nullable=True),
        sa.Column(
            "status",
            sa.Enum(
                "open",
                "dismissed",
                "removed",
                name="report_status",
                native_enum=False,
                create_constraint=True,
                length=20,
            ),
            nullable=False,
        ),
        sa.Column("resolved_by", sa.Uuid(), nullable=True),
        sa.Column("resolved_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["item_id"], ["media_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reporter_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["resolved_by"], ["users.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_reports_one_open",
        "reports",
        ["item_id", "reporter_id"],
        unique=True,
        postgresql_where=sa.text("status = 'open'"),
    )
    op.add_column("media_items", sa.Column("description", sa.String(length=2000), nullable=True))
    op.add_column(
        "media_items", sa.Column("published_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.add_column("media_items", sa.Column("removal_reason", sa.String(length=500), nullable=True))
    op.create_index(
        "ix_media_items_public",
        "media_items",
        ["published_at", "id"],
        unique=False,
        postgresql_where=sa.text("visibility = 'public' AND status = 'ready'"),
    )
    op.add_column("users", sa.Column("handle", sa.String(length=30), nullable=True))
    op.add_column("users", sa.Column("bio", sa.String(length=500), nullable=True))
    op.add_column("users", sa.Column("quota_mb", sa.Integer(), nullable=True))
    op.add_column(
        "users", sa.Column("terms_accepted_at", sa.DateTime(timezone=True), nullable=True)
    )
    op.create_unique_constraint("users_handle_key", "users", ["handle"])
    # Alembic no detecta los cambios en los CHECK: van a mano.
    op.create_check_constraint(
        "ck_media_public_has_date",
        "media_items",
        "visibility = 'private' OR published_at IS NOT NULL",
    )
    op.drop_constraint("media_license", "media_items", type_="check")
    op.create_check_constraint(
        "media_license", "media_items", "license IN ('own', 'cc0', 'cc_by', 'cc_by_sa', 'other')"
    )
    # Para buscar sin tildes. En PostgreSQL viene incluida.
    op.execute("CREATE EXTENSION IF NOT EXISTS unaccent")


def downgrade() -> None:
    op.drop_constraint("media_license", "media_items", type_="check")
    op.execute("UPDATE media_items SET license = 'other' WHERE license = 'cc_by_sa'")
    op.create_check_constraint(
        "media_license", "media_items", "license IN ('own', 'cc0', 'cc_by', 'other')"
    )
    op.drop_constraint("ck_media_public_has_date", "media_items", type_="check")
    op.drop_constraint("users_handle_key", "users", type_="unique")
    op.drop_column("users", "terms_accepted_at")
    op.drop_column("users", "quota_mb")
    op.drop_column("users", "bio")
    op.drop_column("users", "handle")
    op.drop_index(
        "ix_media_items_public",
        table_name="media_items",
        postgresql_where=sa.text("visibility = 'public' AND status = 'ready'"),
    )
    op.drop_column("media_items", "removal_reason")
    op.drop_column("media_items", "published_at")
    op.drop_column("media_items", "description")
    op.drop_index(
        "ix_reports_one_open", table_name="reports", postgresql_where=sa.text("status = 'open'")
    )
    op.drop_table("reports")
    op.drop_index("ix_claims_uploader_status", table_name="claims")
    op.drop_index(op.f("ix_claims_item_id"), table_name="claims")
    op.drop_table("claims")
    op.drop_index(op.f("ix_follows_channel_id"), table_name="follows")
    op.drop_table("follows")
    op.drop_index("ix_rate_hits_key_at", table_name="rate_hits")
    op.drop_table("rate_hits")
