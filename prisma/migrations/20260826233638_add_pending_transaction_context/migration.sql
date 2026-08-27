-- AlterTable
ALTER TABLE "users" ADD COLUMN     "pendingContext" JSONB,
ADD COLUMN     "pending_expires_at" TIMESTAMP(3),
ADD COLUMN     "pending_token" TEXT;
