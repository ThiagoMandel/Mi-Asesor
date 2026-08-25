# Mi Asesor

Assistente financeiro por WhatsApp para a Argentina.

## Stack

- Next.js (App Router) + TypeScript
- PostgreSQL (Supabase) via Prisma
- Anthropic Claude (categorização automática e consultas financeiras)
- WhatsApp Business Cloud API

## Estrutura

```
src/
  app/                    rotas Next.js (App Router)
    api/webhooks/whatsapp/ endpoint do webhook do WhatsApp
  lib/
    db.ts                 Prisma client singleton
    env.ts                validação de variáveis de ambiente
    ai/                    client Anthropic
    whatsapp/              client da WhatsApp Cloud API
  modules/                 código de domínio (users, subscriptions, transactions, categories, cashflow)
  types/                    tipos compartilhados
prisma/
  schema.prisma            modelo de dados
```

## Setup

1. Copie `.env.example` para `.env` e preencha com as credenciais do Supabase, WhatsApp e Anthropic.
2. `npm install`
3. `npx prisma generate`
4. `npx prisma migrate dev --name init` (roda contra o Supabase configurado em `DATABASE_URL`/`DIRECT_URL`)
5. `npm run dev`

## Status

Etapa atual: estrutura inicial do projeto e schema de dados. Nenhuma lógica de negócio foi implementada ainda.
