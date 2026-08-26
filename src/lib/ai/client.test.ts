import test from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { anthropic, extractTransactionFromText } from "./client.ts";

function withEnv(vars: Record<string, string | undefined>, fn: () => Promise<void>) {
  const originals: Record<string, string | undefined> = {};
  for (const key of Object.keys(vars)) {
    originals[key] = process.env[key];
    if (vars[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = vars[key];
    }
  }

  return fn().finally(() => {
    for (const key of Object.keys(originals)) {
      if (originals[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originals[key];
      }
    }
  });
}

const FAKE_TOOL_USE_RESPONSE = {
  model: "claude-haiku-4-5-20251001",
  stop_reason: "tool_use",
  usage: {
    input_tokens: 1145,
    output_tokens: 110,
    cache_creation_input_tokens: 0,
    cache_read_input_tokens: 0,
  },
  content: [
    {
      type: "tool_use",
      input: {
        type: "EXPENSE",
        amount: 42,
        currency: null,
        currency_explicit: false,
        category_hint: null,
        merchant_or_description: null,
        date_hint: null,
        ambiguous: false,
        clarifying_question_es_ar: null,
      },
    },
  ],
};

// C + D: MOCK_AI=true nunca llama a Anthropic, y devuelve exactamente la fixture.
test("MOCK_AI=true nunca llama al cliente de Anthropic", () =>
  withEnv({ MOCK_AI: "true", AI_ENABLED: undefined }, async () => {
    const createSpy = mock.method(anthropic.messages, "create", async () => {
      throw new Error("No debería llamarse a la API real de Anthropic en modo MOCK_AI.");
    });

    try {
      const result = await extractTransactionFromText("Gasté 8500 en el súper.");

      assert.equal(createSpy.mock.callCount(), 0, "anthropic.messages.create no debe ser invocado");
      assert.equal(result.candidate.type, "EXPENSE");
      assert.equal(result.candidate.amount, 8500);
      // Modo mock: no hubo llamada real, no debe generarse un registro de usage.
      assert.equal(result.usage, null);
    } finally {
      createSpy.mock.restore();
    }
  }));

test("MOCK_AI=true devuelve exactamente la fixture correspondiente", () =>
  withEnv({ MOCK_AI: "true" }, async () => {
    const createSpy = mock.method(anthropic.messages, "create", async () => {
      throw new Error("No debería llamarse a la API real de Anthropic en modo MOCK_AI.");
    });

    try {
      const result = await extractTransactionFromText("Hoy gasté R$ 100.");
      assert.deepEqual(result.candidate, {
        type: "EXPENSE",
        amount: 100,
        currency: "BRL",
        currency_explicit: true,
        category_hint: null,
        merchant_or_description: null,
        date_hint: "today",
        ambiguous: false,
        clarifying_question_es_ar: null,
      });
    } finally {
      createSpy.mock.restore();
    }
  }));

// C: mensaje válido continua llamando el camino de IA cuando MOCK_AI=false y AI_ENABLED=true.
test("MOCK_AI=false + AI_ENABLED=true sí intenta llamar al cliente de Anthropic", () =>
  withEnv({ MOCK_AI: "false", AI_ENABLED: "true" }, async () => {
    const createSpy = mock.method(anthropic.messages, "create", async () => FAKE_TOOL_USE_RESPONSE);

    try {
      const result = await extractTransactionFromText("cualquier mensaje");

      assert.equal(createSpy.mock.callCount(), 1, "en modo real, anthropic.messages.create debe ser invocado");
      assert.equal(result.candidate.amount, 42);
      assert.ok(result.usage, "debe devolver metadata de usage en modo real");
      assert.equal(result.usage?.success, true);
      assert.equal(result.usage?.inputTokens, 1145);
      assert.equal(result.usage?.outputTokens, 110);
      assert.equal(result.usage?.model, "claude-haiku-4-5-20251001");
      assert.ok(typeof result.usage?.estimatedCostUsd === "number");
      assert.ok((result.usage?.estimatedCostUsd ?? 0) > 0);
    } finally {
      createSpy.mock.restore();
    }
  }));

// E: AI_ENABLED=false impide la llamada real, incluso con MOCK_AI=false.
test("AI_ENABLED=false impide cualquier llamada real a Anthropic", () =>
  withEnv({ MOCK_AI: "false", AI_ENABLED: "false" }, async () => {
    const createSpy = mock.method(anthropic.messages, "create", async () => {
      throw new Error("No debería llamarse a la API real de Anthropic con AI_ENABLED=false.");
    });

    try {
      const result = await extractTransactionFromText("Gasté 8500 en el súper.");

      assert.equal(createSpy.mock.callCount(), 0, "anthropic.messages.create no debe ser invocado");
      assert.equal(result.candidate.ambiguous, true);
      assert.ok(result.candidate.clarifying_question_es_ar);
      // No hubo llamada real: no se debe generar un registro de usage.
      assert.equal(result.usage, null);
    } finally {
      createSpy.mock.restore();
    }
  }));

test("una llamada real que falla se contabiliza con success=false y sin tokens", () =>
  withEnv({ MOCK_AI: "false", AI_ENABLED: "true" }, async () => {
    const createSpy = mock.method(anthropic.messages, "create", async () => {
      throw new Error("Fallo simulado de red");
    });

    try {
      const result = await extractTransactionFromText("Gasté 8500 en el súper.");

      assert.equal(createSpy.mock.callCount(), 1);
      assert.ok(result.usage, "una llamada real fallida sí debe contabilizarse");
      assert.equal(result.usage?.success, false);
      assert.equal(result.usage?.inputTokens, null);
      assert.equal(result.usage?.outputTokens, null);
      assert.equal(result.usage?.estimatedCostUsd, null);
      assert.equal(result.candidate.ambiguous, true);
    } finally {
      createSpy.mock.restore();
    }
  }));

// I: ningún secreto aparece en los logs, en ningún modo.
test("ningún secreto aparece en los logs durante las llamadas", () =>
  withEnv({ MOCK_AI: "true" }, async () => {
    const originalLog = console.log;
    const originalError = console.error;
    const captured: string[] = [];

    console.log = (...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    };
    console.error = (...args: unknown[]) => {
      captured.push(args.map(String).join(" "));
    };

    try {
      await extractTransactionFromText("Gasté 8500 en el súper.");
    } finally {
      console.log = originalLog;
      console.error = originalError;
    }

    const secrets = [
      process.env.ANTHROPIC_API_KEY,
      process.env.WHATSAPP_TOKEN,
      process.env.WHATSAPP_APP_SECRET,
      process.env.DATABASE_URL,
    ].filter((value): value is string => Boolean(value && value.length > 0));

    for (const secret of secrets) {
      for (const line of captured) {
        assert.ok(!line.includes(secret), `un log contuvo un valor secreto: "${line}"`);
      }
    }
  }));
