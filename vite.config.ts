import { defineConfig, type Plugin } from 'vite';
import path from 'node:path';
import fs from 'node:fs';

interface SkylineEntry {
  playerId: string;
  handle: string;
  towerName: string;
  cityName: string;
  floors: number;
  basements: number;
  stars: number;
  incomePerSec: number;
  hasHelipad: boolean;
  hasSubway: boolean;
  applause: number;
  accentColor: string;
  rooms: Array<{ floor: number; slot: number; kind: string; level: number }>;
  updatedAt: number;
}

const DEFAULT_NEIGHBORS: SkylineEntry[] = [
  {
    playerId: 'comm_hana',
    handle: '@hana.arch',
    towerName: 'SAKURA GALLERIA',
    cityName: 'Neo Tokyo',
    floors: 5,
    basements: 2,
    stars: 3,
    incomePerSec: 420,
    hasHelipad: true,
    hasSubway: true,
    applause: 18,
    accentColor: '#f472b6',
    rooms: [
      { floor: 0, slot: 0, kind: 'bakery', level: 2 },
      { floor: 0, slot: 1, kind: 'market', level: 2 },
      { floor: 0, slot: 2, kind: 'cafe', level: 2 },
      { floor: 1, slot: 0, kind: 'boutique', level: 2 },
      { floor: 1, slot: 1, kind: 'bookstore', level: 2 },
      { floor: 2, slot: 1, kind: 'ramen', level: 3 },
      { floor: 3, slot: 1, kind: 'zen', level: 2 },
      { floor: 4, slot: 1, kind: 'penthouse', level: 1 },
    ],
    updatedAt: Date.now() - 120_000,
  },
  {
    playerId: 'comm_mateo',
    handle: '@mateo.dev',
    towerName: 'PIXEL PLAZA',
    cityName: 'Metro Harbor',
    floors: 4,
    basements: 1,
    stars: 2,
    incomePerSec: 265,
    hasHelipad: false,
    hasSubway: false,
    applause: 11,
    accentColor: '#38bdf8',
    rooms: [
      { floor: 0, slot: 0, kind: 'cafe', level: 2 },
      { floor: 0, slot: 1, kind: 'techstore', level: 2 },
      { floor: 1, slot: 0, kind: 'arcade', level: 2 },
      { floor: 1, slot: 2, kind: 'cinema', level: 1 },
      { floor: 2, slot: 1, kind: 'startup', level: 2 },
      { floor: 3, slot: 1, kind: 'loft', level: 2 },
    ],
    updatedAt: Date.now() - 240_000,
  },
];

function skylineApiPlugin(): Plugin {
  const dbPath = path.resolve(__dirname, '.skyline-db.json');

  const readDb = (): SkylineEntry[] => {
    try {
      if (fs.existsSync(dbPath)) {
        const parsed = JSON.parse(fs.readFileSync(dbPath, 'utf8'));
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // fallback
    }
    return [...DEFAULT_NEIGHBORS];
  };

  const writeDb = (entries: SkylineEntry[]) => {
    try {
      fs.writeFileSync(dbPath, JSON.stringify(entries.slice(0, 30), null, 2));
    } catch {
      // ignore
    }
  };

  return {
    name: 'skyline-online-api',
    configureServer(server) {
      server.middlewares.use('/api/skyline', (req, res) => {
        res.setHeader('Content-Type', 'application/json');

        if (req.method === 'GET') {
          res.end(JSON.stringify({ towers: readDb() }));
          return;
        }

        if (req.method === 'POST') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk;
          });
          req.on('end', () => {
            try {
              const data = JSON.parse(body || '{}');
              const db = readDb();

              if (data.action === 'applaud' && typeof data.targetId === 'string') {
                const target = db.find((t) => t.playerId === data.targetId);
                if (target) {
                  target.applause = (target.applause || 0) + 1;
                  writeDb(db);
                }
                res.end(JSON.stringify({ ok: true, towers: db }));
                return;
              }

              if (data.tower && typeof data.tower.playerId === 'string') {
                const incoming = data.tower as SkylineEntry;
                incoming.updatedAt = Date.now();
                const idx = db.findIndex((t) => t.playerId === incoming.playerId);
                if (idx >= 0) {
                  incoming.applause = Math.max(incoming.applause || 0, db[idx].applause || 0);
                  db[idx] = incoming;
                } else {
                  db.unshift(incoming);
                }
                writeDb(db);
                res.end(JSON.stringify({ ok: true, towers: db }));
                return;
              }
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Invalid payload' }));
            } catch {
              res.statusCode = 400;
              res.end(JSON.stringify({ error: 'Bad JSON' }));
            }
          });
          return;
        }

        res.statusCode = 405;
        res.end(JSON.stringify({ error: 'Method not allowed' }));
      });
    },
  };
}

export default defineConfig({
  plugins: [skylineApiPlugin()],
  resolve: {
    alias: {
      '@pixelfx': path.resolve(__dirname, 'vendor/pixelfx/src'),
      '@pixelcore': path.resolve(__dirname, 'vendor/pixelcore/skills/pixelcore/assets/engine'),
    },
  },
  server: {
    port: 5173,
    fs: {
      allow: [path.resolve(__dirname)],
    },
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
  },
});
