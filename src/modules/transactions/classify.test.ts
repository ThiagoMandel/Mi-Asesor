import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCandidateFromPending,
  classifyCurrencyHint,
  classifyDateHint,
  classifyTransactionType,
  looksLikeQuery,
  type PendingTransactionContext,
} from "./classify.ts";

test("classifyTransactionType: gastos", () => {
  assert.equal(classifyTransactionType("Pagué algo ayer"), "EXPENSE");
  assert.equal(classifyTransactionType("Gasté algo en el súper"), "EXPENSE");
  assert.equal(classifyTransactionType("Compré algo"), "EXPENSE");
  assert.equal(classifyTransactionType("Me cobraron 8 lucas en el súper"), "EXPENSE");
});

test("classifyTransactionType: ingresos", () => {
  assert.equal(classifyTransactionType("Hoy cobré algo"), "INCOME");
  assert.equal(classifyTransactionType("Me pagaron 500 dólares"), "INCOME");
  assert.equal(classifyTransactionType("Recibí un pago"), "INCOME");
  assert.equal(classifyTransactionType("Gané un premio"), "INCOME");
});

test("classifyTransactionType: 'me cobraron' nunca se confunde con 'cobré' (INCOME)", () => {
  assert.equal(classifyTransactionType("Me cobraron la luz"), "EXPENSE");
  assert.equal(classifyTransactionType("Hoy cobré el sueldo"), "INCOME");
});

test("classifyTransactionType: preguntas nunca se clasifican, aunque contengan un verbo", () => {
  assert.equal(classifyTransactionType("¿Cuánto gasté este mes?"), null);
  assert.equal(classifyTransactionType("Cuanto gaste este mes"), null);
});

test("classifyTransactionType: saludos y agradecimientos no matchean nada", () => {
  assert.equal(classifyTransactionType("Hola"), null);
  assert.equal(classifyTransactionType("Gracias"), null);
  assert.equal(classifyTransactionType("Ayuda"), null);
});

test("classifyTransactionType: fragmentos de respuesta (sin verbo) no matchean", () => {
  assert.equal(classifyTransactionType("70 euros"), null);
  assert.equal(classifyTransactionType("8500"), null);
  assert.equal(classifyTransactionType("200000"), null);
});

test("classifyDateHint", () => {
  assert.equal(classifyDateHint("Pagué algo ayer"), "yesterday");
  assert.equal(classifyDateHint("Hoy cobré algo"), "today");
  assert.equal(classifyDateHint("Gasté algo en el súper"), null);
});

test("classifyCurrencyHint", () => {
  assert.deepEqual(classifyCurrencyHint("70 euros"), { currency: "EUR", explicit: true });
  assert.deepEqual(classifyCurrencyHint("20 dólares"), { currency: "USD", explicit: true });
  assert.deepEqual(classifyCurrencyHint("8500 pesos"), { currency: "ARS", explicit: true });
  assert.deepEqual(classifyCurrencyHint("8500"), { currency: null, explicit: false });
  assert.deepEqual(classifyCurrencyHint("100 reales"), { currency: "BRL", explicit: true });
});

test("looksLikeQuery", () => {
  assert.equal(looksLikeQuery("¿Cuánto gasté este mes?"), true);
  assert.equal(looksLikeQuery("Cuanto gaste este mes"), true);
  assert.equal(looksLikeQuery("Pagué algo ayer"), false);
  assert.equal(looksLikeQuery("Gasté algo en el súper"), false);
});

// buildCandidateFromPending: completa el pending con lo que llega en la respuesta.
// type/dateHint/categoryHint SIEMPRE vienen del pending, nunca de la respuesta —
// es la garantía de que "70 euros" no pierde el "fue un gasto de ayer".

test("pending EXPENSE (ayer) + '70 euros' -> monto y moneda de la respuesta, type y fecha del pending", () => {
  const pending: PendingTransactionContext = {
    type: "EXPENSE",
    dateHint: "yesterday",
    categoryHint: null,
    originalText: "Pagué algo ayer",
  };

  const candidate = buildCandidateFromPending(pending, 70, "70 euros");

  assert.deepEqual(candidate, {
    type: "EXPENSE",
    amount: 70,
    currency: "EUR",
    currency_explicit: true,
    category_hint: null,
    merchant_or_description: null,
    date_hint: "yesterday",
    ambiguous: false,
    clarifying_question_es_ar: null,
  });
});

test("pending EXPENSE (categoría súper) + '8500' -> moneda por defecto, categoría y type preservados", () => {
  const pending: PendingTransactionContext = {
    type: "EXPENSE",
    dateHint: null,
    categoryHint: "Gasté algo en el súper",
    originalText: "Gasté algo en el súper",
  };

  const candidate = buildCandidateFromPending(pending, 8500, "8500");

  assert.equal(candidate.type, "EXPENSE");
  assert.equal(candidate.amount, 8500);
  assert.equal(candidate.currency, null); // sin moneda explícita -> el default se resuelve después, en interpretExtraction
  assert.equal(candidate.currency_explicit, false);
  assert.equal(candidate.category_hint, "Gasté algo en el súper");
  assert.equal(candidate.date_hint, null);
  assert.equal(candidate.ambiguous, false);
});

test("pending INCOME (hoy) + '200000' -> type INCOME y fecha de hoy preservados", () => {
  const pending: PendingTransactionContext = {
    type: "INCOME",
    dateHint: "today",
    categoryHint: null,
    originalText: "Hoy cobré algo",
  };

  const candidate = buildCandidateFromPending(pending, 200000, "200000");

  assert.equal(candidate.type, "INCOME");
  assert.equal(candidate.amount, 200000);
  assert.equal(candidate.currency, null);
  assert.equal(candidate.currency_explicit, false);
  assert.equal(candidate.date_hint, "today");
  assert.equal(candidate.ambiguous, false);
});

test("una frase nueva y completa mientras hay pending no se clasifica como fragmento", () => {
  // Esto es lo que le dice a pipeline.ts que debe descartar el pending viejo
  // y procesar el mensaje como una transacción nueva, en vez de fusionarlo.
  assert.notEqual(classifyTransactionType("Gasté 8500 en el súper"), null);
  assert.equal(classifyTransactionType("Gasté 8500 en el súper"), "EXPENSE");
});
