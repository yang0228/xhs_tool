"""Route images to R2 or the backend's local directory."""
from alembic import op
import sqlalchemy as sa

revision = '51ba93f0c217'
down_revision = 'e32b476190a8'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('images', sa.Column('storage_backend', sa.String(8), server_default='r2', nullable=False))
    op.alter_column('images', 'r2_key', nullable=True)
    op.alter_column('images', 'r2_url', nullable=True)
    op.create_check_constraint('ck_images_storage_backend', 'images',
        "(storage_backend = 'r2' AND r2_key IS NOT NULL AND r2_url IS NOT NULL) OR "
        "(storage_backend = 'local' AND r2_key IS NULL AND r2_url IS NULL)")


def downgrade():
    if op.get_bind().execute(sa.text("SELECT EXISTS (SELECT 1 FROM images WHERE storage_backend = 'local')")).scalar():
        raise RuntimeError('Local images exist. Keep this schema or migrate their files before downgrading.')
    op.drop_constraint('ck_images_storage_backend', 'images', type_='check')
    op.alter_column('images', 'r2_key', nullable=False)
    op.alter_column('images', 'r2_url', nullable=False)
    op.drop_column('images', 'storage_backend')
