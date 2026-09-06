-- Additive deployment step. Review backup and apply to the intended database before app rollout.
ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "sessionVersion" INTEGER NOT NULL DEFAULT 0;
