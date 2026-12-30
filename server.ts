import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchMaker, Server, WebSocketTransport } from 'colyseus';
import express from 'express';
import { DriftRoom } from './src/server/DriftRoom.ts';
import { MULTIPLAYER_CONSTANTS, type RoomListing, type RoomMode, type RoomPhase } from './src/shared/multiplayer/protocol.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';
const isProd = process.env.NODE_ENV === 'production';

async function bootstrap() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  const httpServer = http.createServer(app);

  // Attach Colyseus 0.18 WebSocketTransport to the same port-3000 HTTP server
  const gameServer = new Server({
    transport: new WebSocketTransport({
      server: httpServer,
      pingInterval: 4000,
      pingMaxRetries: 3,
    }),
  });

  gameServer
    .define(MULTIPLAYER_CONSTANTS.ROOM_NAME, DriftRoom)
    .filterBy(['mode', 'trackId', 'isPrivate']);

  // Safe read-only API endpoints
  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'street-drift-online',
      multiplayer: 'colyseus-0.18',
      uptimeSec: Math.round(process.uptime()),
    });
  });

  app.get('/api/rooms', async (req, res) => {
    try {
      const modeFilter = typeof req.query.mode === 'string' ? req.query.mode : undefined;
      const trackFilter = typeof req.query.trackId === 'string' ? req.query.trackId : undefined;
      const rooms = await matchMaker.query({
        name: MULTIPLAYER_CONSTANTS.ROOM_NAME,
        locked: false,
      });

      const list: RoomListing[] = [];
      for (const r of rooms) {
        const meta = (r.metadata ?? {}) as Record<string, unknown>;
        if (meta.isPrivate === true) continue;
        const mode = (typeof meta.mode === 'string' ? meta.mode : 'freeroam') as RoomMode;
        const trackId = typeof meta.trackId === 'string' ? meta.trackId : 'chuysky_tract';
        if (modeFilter && mode !== modeFilter) continue;
        if (trackFilter && trackId !== trackFilter) continue;
        list.push({
          roomId: r.roomId,
          roomCode: typeof meta.roomCode === 'string' ? meta.roomCode : r.roomId.slice(0, 5).toUpperCase(),
          mode,
          trackId,
          clients: r.clients,
          maxClients: r.maxClients,
          phase: (typeof meta.phase === 'string' ? meta.phase : 'racing') as RoomPhase,
        });
      }
      res.json({ rooms: list });
    } catch {
      res.status(500).json({ rooms: [], error: 'room_query_failed' });
    }
  });

  if (isProd) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get(/^(?!\/api\/|\/matchmake\/).*/, (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  await gameServer.listen(PORT, HOST);
  console.log(`[SDO Server] Listening on http://${HOST}:${PORT} (mode=${isProd ? 'production' : 'development'}, colyseus=0.18)`);
}

bootstrap().catch((err) => {
  console.error('[SDO Server] Failed to start:', err);
  process.exit(1);
});
