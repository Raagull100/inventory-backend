import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';
import { db, pool } from './index';
import { categories, inventoryMovements, products, users } from './schema';

async function seed() {
  console.log('Seeding inventory_db...');

  const adminPasswordHash = await bcrypt.hash('Admin@123', 10);
  const staffPasswordHash = await bcrypt.hash('Staff@123', 10);

  await db
    .insert(users)
    .values([
      {
        name: 'Store Admin',
        email: 'admin@inventory.local',
        passwordHash: adminPasswordHash,
        role: 'ADMIN',
      },
      {
        name: 'Floor Staff',
        email: 'staff@inventory.local',
        passwordHash: staffPasswordHash,
        role: 'STAFF',
      },
    ])
    .onConflictDoNothing({ target: users.email });

  const [adminUser] = await db
    .select()
    .from(users)
    .where(eq(users.email, 'admin@inventory.local'))
    .limit(1);

  if (!adminUser) {
    throw new Error('Failed to resolve seeded admin user');
  }

  const categorySeed = [
    { name: 'Electronics', description: 'Electronic devices and gadgets' },
    { name: 'Peripherals', description: 'Keyboards, mice, and desk accessories' },
    { name: 'Office Supplies', description: 'Stationery and everyday office items' },
    { name: 'Storage', description: 'Drives, memory cards, and enclosures' },
  ];

  await db
    .insert(categories)
    .values(categorySeed)
    .onConflictDoNothing({ target: categories.name });

  const allCategories = await db.select().from(categories);
  const categoryByName = new Map(allCategories.map((c) => [c.name, c.id]));

  const productSeed = [
    {
      name: 'Wireless Ergonomic Mouse',
      sku: 'PERI-MOUSE-001',
      description: '2.4GHz + Bluetooth silent ergonomic mouse',
      categoryName: 'Peripherals',
      sellingPrice: '29.99',
      minimumStock: 5,
      initialStock: 25,
    },
    {
      name: 'Mechanical Keyboard TKL',
      sku: 'PERI-KEYB-002',
      description: 'Tenkeyless mechanical keyboard with tactile switches',
      categoryName: 'Peripherals',
      sellingPrice: '89.50',
      minimumStock: 5,
      initialStock: 4, // Intentionally low stock to demonstrate alert
    },
    {
      name: 'USB-C Hub 7-in-1',
      sku: 'ELEC-HUB-003',
      description: 'HDMI 4K, 100W PD, SD/TF card reader',
      categoryName: 'Electronics',
      sellingPrice: '45.00',
      minimumStock: 8,
      initialStock: 18,
    },
    {
      name: '1TB NVMe Portable SSD',
      sku: 'STOR-SSD-004',
      description: 'High-speed USB 3.2 Gen 2 external SSD',
      categoryName: 'Storage',
      sellingPrice: '109.00',
      minimumStock: 4,
      initialStock: 12,
    },
    {
      name: 'A4 Premium Notebook Pack',
      sku: 'OFFC-NOTE-005',
      description: 'Pack of 5 hardcover ruled notebooks',
      categoryName: 'Office Supplies',
      sellingPrice: '14.99',
      minimumStock: 10,
      initialStock: 30,
    },
  ];

  for (const item of productSeed) {
    const categoryId = categoryByName.get(item.categoryName);
    if (!categoryId) continue;

    const existing = await db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.sku, item.sku))
      .limit(1);

    if (existing.length > 0) continue;

    await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(products)
        .values({
          name: item.name,
          sku: item.sku,
          description: item.description,
          categoryId,
          sellingPrice: item.sellingPrice,
          currentStock: item.initialStock,
          minimumStock: item.minimumStock,
          isActive: true,
          updatedById: adminUser.id,
        })
        .returning();

      if (item.initialStock > 0) {
        await tx.insert(inventoryMovements).values({
          productId: created.id,
          movementType: 'ADJUSTMENT_IN',
          quantity: item.initialStock,
          previousStock: 0,
          resultingStock: item.initialStock,
          reason: 'Initial seed stock',
          userId: adminUser.id,
        });
      }
    });
  }

  console.log('Seed completed successfully.');
}

seed()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
