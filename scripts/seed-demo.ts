/**
 * Adds a few days of sample sales to an existing shop so the weekly chart has something to show
 * in the demo video. Test mode only: these records are made up.
 *
 *   npm run seed-demo -- <owner_telegram_user_id>
 */
import 'dotenv/config';
import { openDatabase } from '../src/db/database.js';
import { Repo } from '../src/db/repo.js';
import { addDays, localDate, startOfLocalDay } from '../src/domain/time.js';

const ownerId = Number(process.argv[2]);
if (!ownerId) {
  console.error('Usage: npm run seed-demo -- <owner_telegram_user_id>');
  process.exit(1);
}
const tz = process.env.TIMEZONE || 'Africa/Lagos';
const db = openDatabase(process.env.DATABASE_PATH || './data/casha.db');
const owner = new Repo(db).getUser(ownerId);
if (!owner?.shop_id || owner.role !== 'owner') {
  console.error('That user does not own a shop yet. Run /start in the bot first.');
  process.exit(1);
}
const today = localDate(new Date(), tz);
const samples: [number, string, string, number, 'paid' | 'credit'][] = [
  [-3, 'Tunde', '2 carton indomie', 18000, 'paid'],
  [-3, 'Bola', '1 bag rice', 62000, 'paid'],
  [-2, 'Kemi', '5 tin tomato', 7500, 'paid'],
  [-2, 'Chika', '1 carton milk', 24000, 'credit'],
  [-1, 'Ibrahim', '3 crate egg', 13500, 'paid'],
  [-1, 'Funke', '2 gallon oil', 41000, 'paid'],
];
for (const [offset, name, items, naira, status] of samples) {
  const day = addDays(today, offset);
  const at = new Date(startOfLocalDay(day, tz).getTime() + 11 * 3600_000).toISOString();
  const repo = new Repo(db, () => new Date(at));
  const c = repo.ensureCustomer(owner.shop_id, name);
  repo.insertSale({ shopId: owner.shop_id, customerId: c.id, items, amountKobo: naira * 100, status, verified: false, dueDate: status === 'credit' ? addDays(today, 3) : null, checkId: null, createdBy: ownerId });
}
console.log(`Added ${samples.length} sample sales to shop ${owner.shop_id}.`);
db.close();
