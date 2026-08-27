import test from "node:test";
import assert from "node:assert/strict";
import { extractTransactionFromTextMock } from "./mock.ts";

test("fixture 1: gasto simple sin moneda explícita", async () => {
  const result = await extractTransactionFromTextMock("Gasté 8500 en el súper.");
  assert.deepEqual(result, {
    type: "EXPENSE",
    amount: 8500,
    currency: null,
    currency_explicit: false,
    category_hint: "súper",
    merchant_or_description: "súper",
    date_hint: "today",
    ambiguous: false,
    clarifying_question_es_ar: null,
  });
});

test("fixture 2: gasto con USD explícito", async () => {
  const result = await extractTransactionFromTextMock("Gasté 20 dólares en una cena.");
  assert.equal(result.currency, "USD");
  assert.equal(result.currency_explicit, true);
  assert.equal(result.amount, 20);
  assert.equal(result.type, "EXPENSE");
});

test("fixture 3: monto con separador de miles, sin más datos", async () => {
  const result = await extractTransactionFromTextMock("Gasté 5.000.");
  assert.equal(result.amount, 5000);
  assert.equal(result.currency, null);
  assert.equal(result.category_hint, null);
});

test("fixture 4: ingreso", async () => {
  const result = await extractTransactionFromTextMock("Hoy cobré 200.000.");
  assert.equal(result.type, "INCOME");
  assert.equal(result.amount, 200000);
});

test("fixture 5: mensaje ambiguo sin monto genera clarifying_question", async () => {
  const result = await extractTransactionFromTextMock("Pagué algo ayer.");
  assert.equal(result.amount, null);
  assert.equal(result.ambiguous, true);
  assert.equal(result.date_hint, "yesterday");
  assert.equal(result.clarifying_question_es_ar, "¿Cuánto fue?");
});

test("fixture 6: jerga argentina (lucas)", async () => {
  const result = await extractTransactionFromTextMock("El súper me salió 12 lucas.");
  assert.equal(result.amount, 12000);
  assert.equal(result.category_hint, "súper");
});

test("fixture 7: BRL explícito", async () => {
  const result = await extractTransactionFromTextMock("Hoy gasté R$ 100.");
  assert.equal(result.currency, "BRL");
  assert.equal(result.currency_explicit, true);
  assert.equal(result.amount, 100);
});

test("fixture 8: EUR explícito", async () => {
  const result = await extractTransactionFromTextMock("Compré algo por 30 euros.");
  assert.equal(result.currency, "EUR");
  assert.equal(result.currency_explicit, true);
  assert.equal(result.amount, 30);
});

test("texto sin fixture cae en el fallback seguro (nunca inventa datos)", async () => {
  const result = await extractTransactionFromTextMock("un mensaje cualquiera sin fixture");
  assert.equal(result.type, null);
  assert.equal(result.amount, null);
  assert.equal(result.ambiguous, true);
  assert.notEqual(result.clarifying_question_es_ar, null);
});

test("fixture 9: monto con fecha relativa 'ayer' sin punto final", async () => {
  const result = await extractTransactionFromTextMock("Gasté 5.000 ayer");
  assert.equal(result.amount, 5000);
  assert.equal(result.date_hint, "yesterday");
  assert.equal(result.ambiguous, false);
});

// La comparación de fixtures normaliza acentos, mayúsculas y puntuación final,
// porque un usuario real escribiendo a mano en WhatsApp casi nunca reproduce
// el texto exacto de la fixture (sin esto, cualquier variación mínima caía en
// el fallback genérico en vez de en la fixture correspondiente).
test("normalización: sin punto final todavía matchea la fixture", async () => {
  const result = await extractTransactionFromTextMock("Gasté 20 dólares en una cena");
  assert.equal(result.amount, 20);
  assert.equal(result.currency, "USD");
  assert.equal(result.ambiguous, false);
});

test("normalización: sin acento todavía matchea la fixture", async () => {
  const result = await extractTransactionFromTextMock("Hoy cobre 200.000");
  assert.equal(result.type, "INCOME");
  assert.equal(result.amount, 200000);
});

test("normalización: todo en minúsculas y sin acentos todavía matchea la fixture", async () => {
  const result = await extractTransactionFromTextMock("gaste 8500 en el super");
  assert.equal(result.amount, 8500);
  assert.equal(result.category_hint, "súper");
});

// Fallback determinístico: cuando el monto/frase no coincide con ninguna
// fixture exacta, MOCK_AI ya no debe caer directo en el DEFAULT_FIXTURE
// ambiguo — reusa classifyTransactionType/parseAmountFromText/classifyCurrencyHint
// para armar un candidato válido, igual que el pipeline hace sin IA.

test("fallback determinístico: monto sin fixture exacta (caso reportado)", async () => {
  const result = await extractTransactionFromTextMock("Gasté 5000 en el súper");
  assert.equal(result.type, "EXPENSE");
  assert.equal(result.amount, 5000);
  assert.equal(result.ambiguous, false);
  assert.notEqual(result, undefined);
});

test("fallback determinístico: no está atado a 5000 — otros montos también funcionan", async () => {
  const a = await extractTransactionFromTextMock("Gasté 12345 en el súper");
  assert.equal(a.type, "EXPENSE");
  assert.equal(a.amount, 12345);

  const b = await extractTransactionFromTextMock("Compré 250 en la farmacia");
  assert.equal(b.type, "EXPENSE");
  assert.equal(b.amount, 250);

  const c = await extractTransactionFromTextMock("Hoy cobré 77000");
  assert.equal(c.type, "INCOME");
  assert.equal(c.amount, 77000);
  assert.equal(c.date_hint, "today");
});

test("fallback determinístico: preserva fecha 'ayer' y moneda explícita", async () => {
  const result = await extractTransactionFromTextMock("Pagué 999 dólares ayer");
  assert.equal(result.type, "EXPENSE");
  assert.equal(result.amount, 999);
  assert.equal(result.currency, "USD");
  assert.equal(result.currency_explicit, true);
  assert.equal(result.date_hint, "yesterday");
});

test("fallback determinístico: sin verbo reconocible sigue cayendo en DEFAULT_FIXTURE", async () => {
  const result = await extractTransactionFromTextMock("55555");
  assert.equal(result.type, null);
  assert.equal(result.ambiguous, true);
});

test("fallback determinístico: montos ambiguos no se resuelven arbitrariamente", async () => {
  const result = await extractTransactionFromTextMock(
    "Compré dos cosas, una de 5000 y otra de 3000"
  );
  assert.equal(result.type, null);
  assert.equal(result.amount, null);
  assert.equal(result.ambiguous, true);
});

test("fixtures existentes siguen teniendo prioridad sobre el fallback determinístico", async () => {
  const result = await extractTransactionFromTextMock("Gasté 8500 en el súper.");
  // Si esto viniera del fallback, merchant_or_description sería null y
  // category_hint sería la frase completa, no "súper".
  assert.equal(result.merchant_or_description, "súper");
  assert.equal(result.category_hint, "súper");
});
