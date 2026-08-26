const { PrismaClient } = require("@prisma/client");

const prisma = new PrismaClient();

const CATEGORIES = [
  { name: "Alimentación", type: "EXPENSE", icon: "🛒" },
  { name: "Transporte", type: "EXPENSE", icon: "🚌" },
  { name: "Vivienda", type: "EXPENSE", icon: "🏠" },
  { name: "Salud", type: "EXPENSE", icon: "💊" },
  { name: "Ocio y entretenimiento", type: "EXPENSE", icon: "🎉" },
  { name: "Educación", type: "EXPENSE", icon: "📚" },
  { name: "Ropa", type: "EXPENSE", icon: "👕" },
  { name: "Servicios", type: "EXPENSE", icon: "🧾" },
  { name: "Otros gastos", type: "EXPENSE", icon: "📦" },
  { name: "Sueldo", type: "INCOME", icon: "💼" },
  { name: "Otros ingresos", type: "INCOME", icon: "💰" },
];

async function main() {
  for (const category of CATEGORIES) {
    const existing = await prisma.category.findFirst({
      where: { userId: null, name: category.name, type: category.type },
    });

    if (existing) {
      console.log(`Ya existe: ${category.name} (${category.type})`);
      continue;
    }

    await prisma.category.create({
      data: {
        userId: null,
        name: category.name,
        type: category.type,
        icon: category.icon,
        isSystem: true,
      },
    });

    console.log(`Creada: ${category.name} (${category.type})`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
