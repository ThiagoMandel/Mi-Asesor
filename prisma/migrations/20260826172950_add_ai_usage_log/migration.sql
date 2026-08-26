-- CreateEnum
CREATE TYPE "AiUsageKind" AS ENUM ('EXTRACTION', 'QUERY_INTENT', 'INSIGHT', 'AUDIO', 'VISION');

-- CreateEnum
CREATE TYPE "AiProvider" AS ENUM ('ANTHROPIC');

-- CreateTable
CREATE TABLE "ai_usage_logs" (
    "id" TEXT NOT NULL,
    "user_id" TEXT,
    "wa_message_id" TEXT,
    "kind" "AiUsageKind" NOT NULL,
    "provider" "AiProvider" NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "cache_creation_tokens" INTEGER,
    "cache_read_tokens" INTEGER,
    "estimated_cost_usd" DECIMAL(14,8),
    "latency_ms" INTEGER,
    "success" BOOLEAN NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_logs_user_id_created_at_idx" ON "ai_usage_logs"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "ai_usage_logs_wa_message_id_idx" ON "ai_usage_logs"("wa_message_id");

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_usage_logs" ADD CONSTRAINT "ai_usage_logs_wa_message_id_fkey" FOREIGN KEY ("wa_message_id") REFERENCES "whatsapp_messages"("wa_message_id") ON DELETE SET NULL ON UPDATE CASCADE;
