-- Per-user permission overrides (null = the role's defaults apply)
ALTER TABLE "User" ADD COLUMN "permissions" JSONB;
