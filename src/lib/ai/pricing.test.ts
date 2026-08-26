import test from "node:test";
import assert from "node:assert/strict";
import { calculateAnthropicCost } from "./pricing.ts";

const MODEL = "claude-haiku-4-5-20251001";

test("calcula el costo para un conjunto de tokens conocido", () => {
  // 1145 input tokens, 110 output tokens, sin cache (caso típico de extracción hoy)
  const cost = calculateAnthropicCost({
    model: MODEL,
    inputTokens: 1145,
    outputTokens: 110,
    cacheCreationTokens: null,
    cacheReadTokens: null,
  });

  assert.ok(cost !== null);
  // 1145/1e6 * 1.00 + 110/1e6 * 5.00 = 0.001145 + 0.00055 = 0.001695
  assert.ok(Math.abs((cost as number) - 0.001695) < 1e-9);
});

test("incluye el costo de cache creation y cache read cuando están presentes", () => {
  const cost = calculateAnthropicCost({
    model: MODEL,
    inputTokens: 1000,
    outputTokens: 100,
    cacheCreationTokens: 2000,
    cacheReadTokens: 5000,
  });

  // 1000/1e6*1.00 + 100/1e6*5.00 + 2000/1e6*1.25 + 5000/1e6*0.10
  const expected = 0.001 + 0.0005 + 0.0025 + 0.0005;
  assert.ok(cost !== null);
  assert.ok(Math.abs((cost as number) - expected) < 1e-9);
});

test("devuelve null cuando faltan los tokens básicos (llamada fallida)", () => {
  assert.equal(
    calculateAnthropicCost({
      model: MODEL,
      inputTokens: null,
      outputTokens: null,
      cacheCreationTokens: null,
      cacheReadTokens: null,
    }),
    null
  );
});

test("devuelve null para un modelo sin tabla de precios", () => {
  assert.equal(
    calculateAnthropicCost({
      model: "modelo-inexistente",
      inputTokens: 100,
      outputTokens: 10,
      cacheCreationTokens: null,
      cacheReadTokens: null,
    }),
    null
  );
});
