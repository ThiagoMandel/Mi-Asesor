import type { Category, FlowType } from "@prisma/client";
import { prisma } from "@/lib/db";

const SYNONYMS: Record<string, string[]> = {
  alimentacion: [
    "super",
    "supermercado",
    "almacen",
    "verduleria",
    "kiosco",
    "comida",
    "restaurante",
    "cena",
    "almuerzo",
    "delivery",
  ],
  transporte: ["nafta", "combustible", "uber", "taxi", "colectivo", "subte", "peaje", "estacionamiento"],
  vivienda: ["alquiler", "expensas", "luz", "gas", "agua"],
  salud: ["farmacia", "medico", "doctor", "remedio"],
  "ocio y entretenimiento": ["cine", "salida", "bar", "boliche", "streaming"],
  servicios: ["internet", "celular", "telefono", "netflix", "spotify"],
};

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .trim();
}

export async function findBestCategory(
  userId: string,
  type: FlowType,
  hint: string | null
): Promise<Category | null> {
  if (!hint) return null;

  const categories = await prisma.category.findMany({
    where: {
      type,
      OR: [{ userId: null }, { userId }],
    },
  });

  if (categories.length === 0) return null;

  const normalizedHint = normalize(hint);

  const directMatch = categories.find((category) =>
    normalizedHint.includes(normalize(category.name))
  );
  if (directMatch) return directMatch;

  for (const category of categories) {
    const synonyms = SYNONYMS[normalize(category.name)];
    if (synonyms?.some((word) => normalizedHint.includes(word))) {
      return category;
    }
  }

  return null;
}
