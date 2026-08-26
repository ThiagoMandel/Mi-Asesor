import test from "node:test";
import assert from "node:assert/strict";
import { parseAmountFromText } from "./amount.ts";

test("separador de miles con punto (formato argentino)", () => {
  assert.deepEqual(parseAmountFromText("Gasté 5.000 en el súper"), {
    status: "single",
    value: 5000,
  });
  assert.deepEqual(parseAmountFromText("Gasté 8.500"), { status: "single", value: 8500 });
});

test("decimal con coma", () => {
  assert.deepEqual(parseAmountFromText("Gasté 5,50"), { status: "single", value: 5.5 });
});

test("números simples sin formato", () => {
  assert.deepEqual(parseAmountFromText("Gasté 8500"), { status: "single", value: 8500 });
  assert.deepEqual(parseAmountFromText("Gasté 20 dólares"), { status: "single", value: 20 });
});

test("jerga argentina: lucas y mil", () => {
  assert.deepEqual(parseAmountFromText("El súper me salió 12 lucas"), {
    status: "single",
    value: 12000,
  });
  assert.deepEqual(parseAmountFromText("Compré algo por 5 mil"), {
    status: "single",
    value: 5000,
  });
  assert.deepEqual(parseAmountFromText("200 mil"), { status: "single", value: 200000 });
});

test("monto con prefijo/sufijo de moneda", () => {
  assert.deepEqual(parseAmountFromText("$5.000"), { status: "single", value: 5000 });
  assert.deepEqual(parseAmountFromText("ARS 5000"), { status: "single", value: 5000 });
  assert.deepEqual(parseAmountFromText("USD 20"), { status: "single", value: 20 });
  assert.deepEqual(parseAmountFromText("R$ 100"), { status: "single", value: 100 });
  assert.deepEqual(parseAmountFromText("€ 30"), { status: "single", value: 30 });
});

test("números que no son montos financieros se ignoran", () => {
  assert.deepEqual(parseAmountFromText("Compré el producto número 5"), { status: "none" });
});

test("mensaje sin ningún monto", () => {
  assert.deepEqual(parseAmountFromText("Pagué algo ayer"), { status: "none" });
});

test("múltiples montos en el mismo mensaje son ambiguos", () => {
  const result = parseAmountFromText("Compré dos cosas, una de 5000 y otra de 3000");
  assert.equal(result.status, "ambiguous");
  if (result.status === "ambiguous") {
    assert.deepEqual(new Set(result.values), new Set([5000, 3000]));
  }
});

// Gate determinístico previo a la IA (pipeline.ts llama a parseAmountFromText
// antes de extractTransactionFromText): estos son exactamente los mensajes que
// NO deben disparar una llamada a Anthropic — cubren tanto el status "none"
// como "ambiguous", las dos condiciones que activan el gate.
test("gate: saludos y agradecimientos no tienen monto (status none)", () => {
  assert.equal(parseAmountFromText("Hola").status, "none");
  assert.equal(parseAmountFromText("Gracias").status, "none");
  assert.equal(parseAmountFromText("Ayuda").status, "none");
});

test("gate: mensaje sin monto concreto (status none)", () => {
  assert.equal(parseAmountFromText("Pagué algo ayer.").status, "none");
  assert.equal(parseAmountFromText("¿Cuánto gasté este mes?").status, "none");
  assert.equal(parseAmountFromText("Compré algo").status, "none");
});

test("gate: múltiples montos sin contexto adicional (status ambiguous)", () => {
  assert.equal(parseAmountFromText("una de 5000 y otra de 3000").status, "ambiguous");
});
