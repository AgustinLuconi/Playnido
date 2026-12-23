"""video en varias calidades, avance y posición

Revision ID: 0002
Revises: 0001
Create Date: 2026-12-23
"""

from collections.abc import Sequence

import sqlalchemy as sa

from alembic import op

revision: str = "0002"
down_revision: str | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "playback_positions",
        sa.Column("user_id", sa.Uuid(), nullable=False),
        sa.Column("item_id", sa.Uuid(), nullable=False),
        sa.Column("seconds", sa.Float(), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["item_id"], ["media_items.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("user_id", "item_id"),
    )
    op.create_index("ix_playback_positions_item_id", "playback_positions", ["item_id"])
    op.add_column(
        "media_items", sa.Column("progress", sa.Integer(), server_default="0", nullable=False)
    )
    op.add_column("renditions", sa.Column("name", sa.String(length=20)))
    op.add_column("renditions", sa.Column("width", sa.Integer()))
    op.add_column("renditions", sa.Column("height", sa.Integer()))
    op.add_column("renditions", sa.Column("bandwidth", sa.Integer()))
    op.add_column("renditions", sa.Column("playlist", sa.Text()))
    op.drop_constraint("rendition_kind", "renditions", type_="check")
    op.create_check_constraint(
        "rendition_kind", "renditions", "kind IN ('audio', 'hls_video', 'hls_audio')"
    )
    op.alter_column("jobs", "started_at", new_column_name="heartbeat_at")


def downgrade() -> None:
    op.alter_column("jobs", "heartbeat_at", new_column_name="started_at")
    # Los videos no existen en la versión anterior.
    op.execute("DELETE FROM media_items WHERE kind = 'video'")
    op.drop_constraint("rendition_kind", "renditions", type_="check")
    op.create_check_constraint("rendition_kind", "renditions", "kind IN ('audio')")
    for column in ("playlist", "bandwidth", "height", "width", "name"):
        op.drop_column("renditions", column)
    op.drop_column("media_items", "progress")
    op.drop_table("playback_positions")
