import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { getDb } from "./db.ts";
import { normalizeAllergens, normalizeDiet } from "./guardrails.ts";
import { CITY_COORDS, type Diet, type UserProfile } from "./types.ts";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AuthenticatedRequest extends Request {
  user?: UserProfile;
  bearerToken?: string;
}

interface UserRow {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: string;
  allergens_json: string;
  budget: number;
  is_eval: number;
  created_at: string;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, stored: string): boolean {
  const [salt, expectedHex] = stored.split(":");
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, "hex");
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function hashToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function rowToProfile(row: UserRow): UserProfile {
  let allergens: string[] = [];
  try {
    const parsed = JSON.parse(row.allergens_json);
    if (Array.isArray(parsed)) allergens = parsed;
  } catch {
    allergens = [];
  }
  return {
    id: row.id,
    email: row.email,
    name: row.name,
    city: row.city,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    diet: normalizeDiet(row.diet),
    allergens: normalizeAllergens(allergens),
    budget: row.budget,
    isEval: row.is_eval === 1,
    createdAt: row.created_at,
  };
}

export function createSessionToken(userId: string): string {
  const db = getDb();
  const rawToken = `twg_${crypto.randomBytes(24).toString("base64url")}`;
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_TTL_MS);

  db.prepare(
    `INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)`
  ).run(tokenHash, userId, now.toISOString(), expires.toISOString());

  return rawToken;
}

export function revokeSessionToken(rawToken: string): void {
  const db = getDb();
  db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(hashToken(rawToken));
}

export function getUserByToken(rawToken: string): UserProfile | null {
  if (!rawToken || rawToken.length < 10) return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT u.*, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash) as (UserRow & { expires_at: string }) | undefined;

  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    db.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(tokenHash);
    return null;
  }
  return rowToProfile(row);
}

export function createUserAccount(input: {
  email: string;
  password: string;
  name: string;
  city?: string;
  address?: string;
  diet?: Diet;
  allergens?: string[];
  budget?: number;
}): { user: UserProfile; token: string } {
  const db = getDb();
  const normalizedEmail = input.email.trim().toLowerCase();
  const existing = db.prepare(`SELECT id FROM users WHERE email = ?`).get(normalizedEmail);
  if (existing) {
    throw new Error("An account with this email already exists.");
  }

  const city = input.city && CITY_COORDS[input.city] ? input.city : "Bengaluru";
  const coords = CITY_COORDS[city];
  const userId = `usr_${crypto.randomBytes(8).toString("hex")}`;
  const now = new Date().toISOString();
  const diet = normalizeDiet(input.diet ?? "veg");
  const allergens = normalizeAllergens(input.allergens ?? []);
  const budget = Math.max(100, Math.min(20000, Math.round(input.budget ?? 500)));

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
  ).run(
    userId,
    normalizedEmail,
    hashPassword(input.password),
    input.name.trim() || "Twiggy Diner",
    city,
    input.address?.trim() || coords.defaultAddress,
    coords.lat,
    coords.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(userId)!;
  const token = createSessionToken(userId);
  return { user, token };
}

export function createEvalUser(input: {
  diet?: string;
  allergens?: string[];
  city?: string;
  budget?: number;
  name?: string;
  address?: string;
}): { user: UserProfile; token: string } {
  const db = getDb();
  const cityKey = input.city
    ? Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === input.city!.trim().toLowerCase()) || "Bengaluru"
    : "Bengaluru";
  const coords = CITY_COORDS[cityKey];
  const userId = `eval_${crypto.randomBytes(8).toString("hex")}`;
  const email = `${userId}@eval.twiggy.local`;
  const randomSecret = crypto.randomBytes(24).toString("hex");
  const now = new Date().toISOString();
  const diet = normalizeDiet(input.diet ?? "veg");
  const allergens = normalizeAllergens(input.allergens ?? []);
  const budget = Math.max(100, Math.min(50000, Math.round(input.budget ?? 500)));

  db.prepare(
    `INSERT INTO users (id, email, password_hash, name, city, address, lat, lng, diet, allergens_json, budget, is_eval, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
  ).run(
    userId,
    email,
    hashPassword(randomSecret),
    input.name?.trim() || `${cityKey} ${diet === "jain" ? "Jain" : diet === "nonveg" ? "Non-Veg" : diet === "eggetarian" ? "Egg" : "Veg"} Diner`,
    cityKey,
    input.address?.trim() || coords.defaultAddress,
    coords.lat,
    coords.lng,
    diet,
    JSON.stringify(allergens),
    budget,
    now
  );

  const user = getUserById(userId)!;
  const token = createSessionToken(userId);
  return { user, token };
}

export function loginUser(email: string, password: string): { user: UserProfile; token: string } | null {
  const db = getDb();
  const row = db
    .prepare(`SELECT * FROM users WHERE email = ?`)
    .get(email.trim().toLowerCase()) as UserRow | undefined;

  if (!row) return null;
  if (!verifyPassword(password, row.password_hash)) return null;

  const token = createSessionToken(row.id);
  return { user: rowToProfile(row), token };
}

export function getUserById(userId: string): UserProfile | null {
  const db = getDb();
  const row = db.prepare(`SELECT * FROM users WHERE id = ?`).get(userId) as UserRow | undefined;
  return row ? rowToProfile(row) : null;
}

export function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    city?: string;
    address?: string;
    diet?: string;
    allergens?: string[];
    budget?: number;
  }
): UserProfile {
  const existing = getUserById(userId);
  if (!existing) throw new Error("User not found.");

  const db = getDb();
  const city = updates.city
    ? Object.keys(CITY_COORDS).find((c) => c.toLowerCase() === updates.city!.trim().toLowerCase()) || existing.city
    : existing.city;
  const coords = CITY_COORDS[city] ?? { lat: existing.lat, lng: existing.lng, defaultAddress: existing.address };
  const cityChanged = city !== existing.city;

  const name = updates.name?.trim() || existing.name;
  const address = updates.address?.trim() || (cityChanged ? coords.defaultAddress : existing.address);
  const lat = cityChanged ? coords.lat : existing.lat;
  const lng = cityChanged ? coords.lng : existing.lng;
  const diet = updates.diet ? normalizeDiet(updates.diet) : existing.diet;
  const allergens = updates.allergens ? normalizeAllergens(updates.allergens) : existing.allergens;
  const budget =
    typeof updates.budget === "number" && Number.isFinite(updates.budget)
      ? Math.max(100, Math.min(50000, Math.round(updates.budget)))
      : existing.budget;

  db.prepare(
    `UPDATE users SET name = ?, city = ?, address = ?, lat = ?, lng = ?, diet = ?, allergens_json = ?, budget = ? WHERE id = ?`
  ).run(name, city, address, lat, lng, diet, JSON.stringify(allergens), budget, userId);

  return getUserById(userId)!;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== "string") return null;
  const parts = header.split(" ");
  if (parts.length !== 2 || parts[0].toLowerCase() !== "bearer") return null;
  return parts[1].trim() || null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: "Authentication required. Provide Authorization: Bearer <token>." });
    return;
  }
  const user = getUserByToken(token);
  if (!user) {
    res.status(401).json({ error: "Invalid or expired bearer token." });
    return;
  }
  req.user = user;
  req.bearerToken = token;
  next();
}
