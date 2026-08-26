import test from "node:test";
import assert from "node:assert/strict";
import { mock } from "node:test";
import { anthropic, extractTransactionFromText } from "./client.ts";

test("MOCK_AI=true nunca llama al cliente de Anthropic", async () => {
  const originalMockAi = process.env.MOCK_AI;
  process.env.MOCK_AI = "true";

  const createSpy = mock.method(anthropic.messages, "create", async () => {
    throw new Error("No debería llamarse a la API real de Anthropic en modo MOCK_AI.");
  });

  try {
    const result = await extractTransactionFromText("Gasté 8500 en el súper.");

    assert.equal(createSpy.mock.callCount(), 0, "anthropic.messages.create no debe ser invocado");
    assert.equal(result.type, "EXPENSE");
    assert.equal(result.amount, 8500);
  } finally {
    createSpy.mock.restore();
    process.env.MOCK_AI = originalMockAi;
  }
});

test("MOCK_AI=true devuelve exactamente la fixture correspondiente", async () => {
  const originalMockAi = process.env.MOCK_AI;
  process.env.MOCK_AI = "true";

  const createSpy = mock.method(anthropic.messages, "create", async () => {
    throw new Error("No debería llamarse a la API real de Anthropic en modo MOCK_AI.");
  });

  try {
    const result = await extractTransactionFromText("Hoy gasté R$ 100.");
    assert.deepEqual(result, {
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
    process.env.MOCK_AI = originalMockAi;
  }
});

test("MOCK_AI=false (o ausente) sí intenta llamar al cliente de Anthropic", async () => {
  const originalMockAi = process.env.MOCK_AI;
  process.env.MOCK_AI = "false";

  const fakeToolUseResponse = {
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

  // Interceptamos la llamada real para no gastar créditos ni requerir red en el test:
  // igual verificamos que, en modo real, el código SÍ intenta invocar la API.
  const createSpy = mock.method(anthropic.messages, "create", async () => fakeToolUseResponse);

  try {
    const result = await extractTransactionFromText("cualquier mensaje");

    assert.equal(createSpy.mock.callCount(), 1, "en modo real, anthropic.messages.create debe ser invocado");
    assert.equal(result.amount, 42);
  } finally {
    createSpy.mock.restore();
    process.env.MOCK_AI = originalMockAi;
  }
});
