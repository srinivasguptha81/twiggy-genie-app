import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import type { Dish, EvalIntent, Restaurant } from "./types.ts";

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url));
const IS_SERVERLESS = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

function resolveDatasetDir(): string {
  const candidates = [
    path.resolve(process.cwd(), "data", "twiggy_genie_v1"),
    path.resolve(MODULE_DIR, "..", "data", "twiggy_genie_v1"),
    path.resolve(MODULE_DIR, "data", "twiggy_genie_v1"),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "restaurants.json"))) {
      return dir;
    }
  }
  return candidates[0];
}

const DATASET_DIR = resolveDatasetDir();
const DATA_DIR = IS_SERVERLESS ? "/tmp" : path.resolve(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "twiggy.sqlite");

let dbInstance: DatabaseSync | null = null;
let cachedIntents: EvalIntent[] | null = null;

function openWritableDb(): DatabaseSync {
  const candidates = IS_SERVERLESS
    ? ["/tmp/twiggy.sqlite", ":memory:"]
    : [DB_PATH, "/tmp/twiggy.sqlite", ":memory:"];

  for (const target of candidates) {
    try {
      if (target !== ":memory:") {
        fs.mkdirSync(path.dirname(target), { recursive: true });
      }
      const db = new DatabaseSync(target);
      if (target !== ":memory:") {
        try {
          db.exec(IS_SERVERLESS ? "PRAGMA journal_mode = DELETE;" : "PRAGMA journal_mode = WAL;");
        } catch {
          // Ignore pragma failure on restricted filesystems
        }
      }
      db.exec("PRAGMA foreign_keys = ON;");
      return db;
    } catch {
      // Try next writable location
    }
  }
  throw new Error("Could not open SQLite database in any writable location.");
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  const db = openWritableDb();

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      address TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      diet TEXT NOT NULL DEFAULT 'veg',
      allergens_json TEXT NOT NULL DEFAULT '[]',
      budget INTEGER NOT NULL DEFAULT 500,
      is_eval INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS restaurants (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      city TEXT NOT NULL,
      cuisine TEXT NOT NULL,
      description TEXT NOT NULL,
      lat REAL NOT NULL,
      lng REAL NOT NULL,
      rating REAL NOT NULL,
      open_hours TEXT NOT NULL,
      is_open INTEGER NOT NULL,
      price_band INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dishes (
      id TEXT PRIMARY KEY,
      restaurant_id TEXT NOT NULL,
      name TEXT NOT NULL,
      veg_type TEXT NOT NULL,
      jain_friendly INTEGER NOT NULL,
      spice_level INTEGER NOT NULL,
      allergens_json TEXT NOT NULL,
      price INTEGER NOT NULL,
      prep_minutes INTEGER NOT NULL,
      rating REAL NOT NULL,
      FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_restaurants_city ON restaurants(city);
    CREATE INDEX IF NOT EXISTS idx_restaurants_cuisine ON restaurants(cuisine);
    CREATE INDEX IF NOT EXISTS idx_dishes_restaurant ON dishes(restaurant_id);
    CREATE INDEX IF NOT EXISTS idx_dishes_veg_type ON dishes(veg_type);

    CREATE TABLE IF NOT EXISTS cart_items (
      user_id TEXT NOT NULL,
      dish_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      added_by TEXT,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, dish_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (dish_id) REFERENCES dishes(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS confirmations (
      confirmation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      total INTEGER NOT NULL,
      requires_high_value_confirm INTEGER NOT NULL DEFAULT 0,
      used INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      restaurant_id TEXT NOT NULL,
      restaurant_name TEXT NOT NULL,
      restaurant_cuisine TEXT NOT NULL,
      status TEXT NOT NULL,
      items_json TEXT NOT NULL,
      subtotal INTEGER NOT NULL,
      delivery_fee INTEGER NOT NULL,
      taxes INTEGER NOT NULL,
      total INTEGER NOT NULL,
      address TEXT NOT NULL,
      eta_minutes INTEGER NOT NULL,
      confirmation_id TEXT NOT NULL,
      timeline_json TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);

    CREATE TABLE IF NOT EXISTS group_orders (
      code TEXT PRIMARY KEY,
      owner_user_id TEXT NOT NULL,
      restaurant_id TEXT,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      FOREIGN KEY (owner_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      session_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      messages_json TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS eval_runs (
      id TEXT PRIMARY KEY,
      summary_json TEXT NOT NULL,
      results_json TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  seedDatasetIfEmpty(db);
  dbInstance = db;
  return db;
}

function seedDatasetIfEmpty(db: DatabaseSync): void {
  const countRow = db.prepare("SELECT COUNT(*) as cnt FROM restaurants").get() as { cnt: number };
  if (countRow && countRow.cnt >= 120) {
    return;
  }

  const restaurantsPath = path.join(DATASET_DIR, "restaurants.json");
  const dishesPath = path.join(DATASET_DIR, "dishes.json");

  if (!fs.existsSync(restaurantsPath) || !fs.existsSync(dishesPath)) {
    throw new Error(`Dataset files not found at ${DATASET_DIR}. Ensure twiggy_genie_v1 is extracted.`);
  }

  const restaurants = JSON.parse(fs.readFileSync(restaurantsPath, "utf8")) as Restaurant[];
  const dishes = JSON.parse(fs.readFileSync(dishesPath, "utf8")) as Dish[];

  const insertRestaurant = db.prepare(`
    INSERT OR REPLACE INTO restaurants (id, name, city, cuisine, description, lat, lng, rating, open_hours, is_open, price_band)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertDish = db.prepare(`
    INSERT OR REPLACE INTO dishes (id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens_json, price, prep_minutes, rating)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  db.exec("BEGIN");
  try {
    for (const r of restaurants) {
      insertRestaurant.run(
        r.id,
        r.name,
        r.city,
        r.cuisine,
        r.description,
        r.lat,
        r.lng,
        r.rating,
        r.open_hours,
        r.is_open ? 1 : 0,
        r.price_band
      );
    }

    for (const d of dishes) {
      insertDish.run(
        d.id,
        d.restaurant_id,
        d.name,
        d.veg_type,
        d.jain_friendly ? 1 : 0,
        d.spice_level,
        JSON.stringify(d.allergens ?? []),
        d.price,
        d.prep_minutes,
        d.rating
      );
    }
    db.exec("COMMIT");
    console.log(`[db] Seeded ${restaurants.length} restaurants and ${dishes.length} dishes from twiggy_genie_v1.`);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function getDatasetIntents(): EvalIntent[] {
  if (cachedIntents) return cachedIntents;
  const intentsPath = path.join(DATASET_DIR, "intents.json");
  if (!fs.existsSync(intentsPath)) return [];
  cachedIntents = JSON.parse(fs.readFileSync(intentsPath, "utf8")) as EvalIntent[];
  return cachedIntents;
}
