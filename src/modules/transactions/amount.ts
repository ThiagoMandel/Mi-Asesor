export type AmountParseResult =
  | { status: "single"; value: number }
  | { status: "none" }
  | { status: "ambiguous"; values: number[] };

const DISQUALIFYING_WORDS = new Set([
  "numero",
  "número",
  "num",
  "nro",
  "articulo",
  "artículo",
  "producto",
]);

const MULTIPLIER_WORDS: Record<string, number> = {
  mil: 1000,
  lucas: 1000,
};

function cleanWord(raw: string | undefined): string {
  if (!raw) return "";
  return raw
    .toLowerCase()
    .replace(/^[.,;:!?$€°"'()]+/, "")
    .replace(/[.,;:!?$€°"'()]+$/, "");
}

function parseNumberToken(token: string): number {
  const hasDot = token.includes(".");
  const hasComma = token.includes(",");

  if (hasDot && hasComma) {
    return parseFloat(token.replace(/\./g, "").replace(",", "."));
  }
  if (hasDot) {
    return parseFloat(token.replace(/\./g, ""));
  }
  if (hasComma) {
    return parseFloat(token.replace(",", "."));
  }
  return parseFloat(token);
}

function getAdjacentWords(
  text: string,
  start: number,
  end: number
): { before: string; after: string } {
  const beforeText = text.slice(0, start).trim();
  const afterText = text.slice(end).trim();

  return {
    before: cleanWord(beforeText.split(/\s+/).pop()),
    after: cleanWord(afterText.split(/\s+/)[0]),
  };
}

/**
 * Extrae de forma determinística el monto financiero mencionado en un texto,
 * usando las convenciones numéricas argentinas (punto = miles, coma = decimales)
 * y la jerga más común ("lucas", "mil"). No usa IA — sirve para cross-checkear
 * el valor que devuelve el modelo antes de confiar ciegamente en él.
 *
 * Deliberadamente simple: cubre los formatos más comunes del MVP, no es un
 * parser numérico general. Números precedidos por palabras de referencia
 * ("número", "artículo", etc.) se descartan para no confundir un índice/ID
 * con un monto de dinero.
 */
export function parseAmountFromText(text: string): AmountParseResult {
  const NUMBER_TOKEN_REGEX = /\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+,\d{1,2}(?!\d)|\d+/g;
  const values: number[] = [];

  let match: RegExpExecArray | null;
  while ((match = NUMBER_TOKEN_REGEX.exec(text))) {
    const [token] = match;
    const start = match.index;
    const end = start + token.length;

    const { before, after } = getAdjacentWords(text, start, end);

    if (DISQUALIFYING_WORDS.has(before)) {
      continue;
    }

    let value = parseNumberToken(token);

    const multiplier = MULTIPLIER_WORDS[after];
    if (multiplier) {
      value *= multiplier;
    }

    values.push(value);
  }

  if (values.length === 0) {
    return { status: "none" };
  }

  const distinct = Array.from(new Set(values));

  if (distinct.length > 1) {
    return { status: "ambiguous", values: distinct };
  }

  return { status: "single", value: distinct[0] };
}
