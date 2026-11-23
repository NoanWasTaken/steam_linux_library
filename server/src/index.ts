import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import { Database } from "bun:sqlite";
import { mkdirSync, existsSync } from "fs";

const allowedOrigin = process.env.CORS_ORIGIN || "http://localhost:3000";

const app = new Hono();
app.use(
  "/*",
  cors({
    origin: allowedOrigin.split(",").map((o) => o.trim()),
  }),
);
app.use("/*", secureHeaders());

const DB_PATH = process.env.DB_PATH || "data/cache.sqlite";
const dbDir = DB_PATH.substring(0, DB_PATH.lastIndexOf("/"));
if (dbDir && !existsSync(dbDir)) mkdirSync(dbDir, { recursive: true });
const db = new Database(DB_PATH);
db.run(`
  CREATE TABLE IF NOT EXISTS game_cache (
    appid INTEGER PRIMARY KEY,
    native INTEGER,
    tier TEXT,
    updated_at TEXT DEFAULT CURRENT_TIMESTAMP
  )
`);
try {
  db.run("ALTER TABLE game_cache ADD COLUMN tier TEXT");
} catch {}

const upsertStmt = db.prepare(
  "INSERT OR REPLACE INTO game_cache (appid, native, tier, updated_at) VALUES (?, ?, ?, ?)",
);

function getCachedData(
  appids: number[],
): { native: Map<number, boolean | null>; tier: Map<number, string | null> } {
  const native = new Map<number, boolean | null>();
  const tier = new Map<number, string | null>();
  const placeholders = appids.map(() => "?").join(",");
  const rows = db
    .query(`SELECT appid, native, tier FROM game_cache WHERE appid IN (${placeholders})`)
    .all(...appids) as { appid: number; native: number | null; tier: string | null }[];
  for (const row of rows) {
    native.set(row.appid, row.native === null ? null : row.native === 1);
    tier.set(row.appid, row.tier ?? null);
  }
  return { native, tier };
}

function saveCache(
  results: { appid: number; isNative: boolean | null; tier: string | null }[],
) {
  const now = new Date().toISOString();
  for (const r of results) {
    if (r.isNative !== null || r.tier !== null) {
      upsertStmt.run(r.appid, r.isNative === null ? null : r.isNative ? 1 : 0, r.tier, now);
    }
  }
}

const rateLimitMap = new Map<string, { count: number; resetAt: number }>();
const RATE_LIMIT = 15;
const RATE_WINDOW_MS = 60_000;

async function fetchWithRetry(
  url: string,
  retries = 3,
): Promise<Response | null> {
  for (let attempt = 0; attempt < retries; attempt++) {
    try {
      return await fetch(url);
    } catch {
      if (attempt < retries - 1) {
        const delay = 200 * Math.pow(2, attempt);
        console.log(
          `retry ${url} in ${delay}ms (attempt ${attempt + 1}/${retries})`,
        );
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }
  return null;
}

function rateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = rateLimitMap.get(ip);
  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(ip, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (entry.count >= RATE_LIMIT) {
    return false;
  }
  entry.count++;
  return true;
}

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json(
    { error: "Internal server error. Please try again later." },
    500,
  );
});

export default {
  port: 3001,
  fetch: app.fetch,
  idleTimeout: 60,
};

const api_key = process.env.STEAM_API_KEY;

async function resolveSteamId(input: string): Promise<string> {
  if (!input.trim()) {
    throw new Error("empty");
  }
  if (/^\d{17}$/.test(input.trim())) {
    return input.trim();
  }
  try {
    const res = await fetch(
      `https://api.steampowered.com/ISteamUser/ResolveVanityURL/v0001/?key=${api_key}&vanityurl=${encodeURIComponent(input.trim())}`,
    );
    if (!res.ok) {
      throw new Error("steam_api_down");
    }
    const body = (await res.json()) as any;
    if (body.response?.success === 1 && body.response?.steamid) {
      return body.response.steamid;
    }
    throw new Error("not_found");
  } catch (e) {
    if (e instanceof Error) {
      if (e.message === "empty") throw e;
      if (e.message === "not_found") throw e;
      if (e.message === "steam_api_down") throw e;
    }
    throw new Error("steam_api_down");
  }
}

app.get("/api/v1/getSteamGames", async (c) => {
  const ip = c.req.header("x-forwarded-for") ?? "unknown";
  if (!rateLimit(ip)) {
    return c.json(
      { error: "Too many requests. Please wait a minute and try again." },
      429,
    );
  }

  const input = c.req.query("steamId") ?? "";
  const t0 = Date.now();

  let steam_id: string;
  try {
    steam_id = await resolveSteamId(input);
  } catch (e) {
    const msg =
      e instanceof Error && e.message === "not_found"
        ? "No Steam account found with that ID or username. Please check and try again."
        : e instanceof Error && e.message === "steam_api_down"
          ? "Steam API is currently unavailable. Please try again later."
          : "Please enter your Steam ID or vanity URL.";
    return c.json({ error: msg }, 400);
  }
  const steamRes = await fetch(
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v0001/?key=${api_key}&steamid=${steam_id}&format=json&include_appInfo=true&include_played_free_games=true`,
  );
  if (!steamRes.ok) {
    return c.json(
      {
        error:
          "Steam API is currently unavailable. Please try again later.",
      },
      502,
    );
  }
  const steamText = await steamRes.text();
  let steamJson: any;
  try {
    steamJson = JSON.parse(steamText);
  } catch {
    return c.json(
      {
        error: "Steam API returned an invalid response. Please try again later.",
      },
      502,
    );
  }

  if (!steamJson.response?.games && steamJson.response?.game_count === 0) {
    return c.json([]);
  }
  if (!steamJson.response?.games) {
    return c.json(
      { error: "Your Steam profile is set to private. Make your game details public to use this tool." },
      403,
    );
  }

  const games: { appid: number; name: string }[] = steamJson.response.games;
  const appids = games.map((g) => g.appid);
  const { native: cachedNative, tier: cachedTier } = getCachedData(appids);

  let fetchedNative = new Map<number, boolean | null>();
  let fetchedTier = new Map<number, string | null>();
  const missingNative = games.filter((g) => !cachedNative.has(g.appid));
  const missingTier = games.filter((g) => !cachedTier.has(g.appid));

  async function fetchNative() {
    if (missingNative.length === 0) return;
    for (let i = 0; i < missingNative.length; i += 20) {
      const batch = missingNative.slice(i, i + 20);
      const results = await Promise.all(
        batch.map(async (game) => {
          const t = Date.now();
          const res = await fetchWithRetry(
            `https://www.protondb.com/proxy/steam/api/appdetails/?appids=${game.appid}`,
          );
          const elapsed = Date.now() - t;
          if (!res) {
            console.log(`appdetails network_error ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, isNative: null };
          }
          if (!res.ok) {
            console.log(`appdetails ${res.status} ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, isNative: null };
          }
          try {
            const body = await res.json();
            const isNative = body[game.appid]?.data?.platforms?.linux ?? null;
            console.log(`appdetails 200 ${game.appid} ${game.name} ${elapsed}ms native=${isNative}`);
            return { appid: game.appid, isNative };
          } catch {
            console.log(`appdetails parse_error ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, isNative: null };
          }
        }),
      );
      for (const r of results) fetchedNative.set(r.appid, r.isNative);
    }
  }

  async function fetchTier() {
    if (missingTier.length === 0) return;
    for (let i = 0; i < missingTier.length; i += 20) {
      const batch = missingTier.slice(i, i + 20);
      const results = await Promise.all(
        batch.map(async (game) => {
          const t = Date.now();
          const res = await fetchWithRetry(
            `https://www.protondb.com/api/v1/reports/summaries/${game.appid}.json`,
          );
          const elapsed = Date.now() - t;
          if (!res) {
            console.log(`protondb network_error ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, tier: null };
          }
          if (!res.ok) {
            console.log(`protondb ${res.status} ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, tier: null };
          }
          try {
            const body = await res.json();
            console.log(`protondb 200 ${game.appid} ${game.name} ${elapsed}ms tier=${body.tier ?? "none"}`);
            return { appid: game.appid, tier: body.tier ?? null };
          } catch {
            console.log(`protondb parse_error ${game.appid} ${game.name} ${elapsed}ms`);
            return { appid: game.appid, tier: null };
          }
        }),
      );
      for (const r of results) fetchedTier.set(r.appid, r.tier);
    }
  }

  await Promise.all([fetchNative(), fetchTier()]);

  const toSave = games
    .map((g) => ({
      appid: g.appid,
      isNative: fetchedNative.get(g.appid) ?? cachedNative.get(g.appid) ?? null,
      tier: fetchedTier.get(g.appid) ?? cachedTier.get(g.appid) ?? null,
    }))
    .filter((r) => r.isNative !== null || r.tier !== null);
  saveCache(toSave);

  const data = games.map((game) => ({
    appid: game.appid,
    name: game.name,
    header_image: `https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${game.appid}/header.jpg`,
    tier: cachedTier.get(game.appid) ?? fetchedTier.get(game.appid) ?? null,
    isNative: cachedNative.get(game.appid) ?? fetchedNative.get(game.appid) ?? null,
  }));

  const total = Date.now() - t0;
  console.log(
    `[${games.length} games] total=${total}ms cache_native=${cachedNative.size} cache_tier=${cachedTier.size}`,
  );
  return c.json(data);
});
