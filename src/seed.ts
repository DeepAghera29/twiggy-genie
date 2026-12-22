import { closeDb, getDb } from './db.js';

const db = getDb();
const counts = db
  .prepare(
    `SELECT (SELECT COUNT(*) FROM restaurants) AS restaurants,
            (SELECT COUNT(*) FROM dishes) AS dishes`,
  )
  .get() as { restaurants: number; dishes: number };
console.log(`Seeded ${counts.restaurants} restaurants and ${counts.dishes} dishes.`);
closeDb();
