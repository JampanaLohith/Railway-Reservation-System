import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ReservationStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

async function readJsonBody(req) {
  const chunks = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > 1024 * 64) {
      throw Object.assign(new Error('Request body too large.'), { statusCode: 413 });
    }
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    throw Object.assign(new Error('Invalid JSON payload.'), { statusCode: 400 });
  }
}

function serveStatic(reqPath, res) {
  const safePath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const fullPath = path.resolve(PUBLIC_DIR, safePath);
  if (!fullPath.startsWith(PUBLIC_DIR) || !fs.existsSync(fullPath)) {
    return false;
  }
  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) return false;

  const ext = path.extname(fullPath);
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': contentType });
  fs.createReadStream(fullPath).pipe(res);
  return true;
}

/**
 * Create the HTTP server for the Railway Reservation System.
 */
export function createServer(options = {}) {
  const store =
    options.store ??
    new ReservationStore({
      trainsPath: options.trainsPath ?? path.join(ROOT_DIR, 'data', 'trains.json'),
      bookingsPath: options.bookingsPath ?? path.join(ROOT_DIR, 'data', 'bookings.json'),
    });

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
      const pathname = url.pathname;

      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, { status: 'ok' });
      }

      if (req.method === 'GET' && pathname === '/api/stations') {
        return sendJson(res, 200, { stations: store.getStations() });
      }

      if (req.method === 'GET' && pathname === '/api/trains') {
        const trains = store.searchTrains({
          from: url.searchParams.get('from') ?? '',
          to: url.searchParams.get('to') ?? '',
          date: url.searchParams.get('date') ?? '',
        });
        return sendJson(res, 200, { trains });
      }

      if (req.method === 'GET' && pathname === '/api/bookings') {
        return sendJson(res, 200, { bookings: store.listBookings() });
      }

      if (req.method === 'POST' && pathname === '/api/bookings') {
        const body = await readJsonBody(req);
        const booking = store.createBooking(body);
        return sendJson(res, 201, { booking });
      }

      const pnrMatch = pathname.match(/^\/api\/bookings\/(\d{10})$/);
      if (req.method === 'GET' && pnrMatch) {
        const booking = store.getBookingByPnr(pnrMatch[1]);
        return sendJson(res, 200, { booking });
      }

      const cancelMatch = pathname.match(/^\/api\/bookings\/(\d{10})\/cancel$/);
      if (req.method === 'POST' && cancelMatch) {
        const booking = store.cancelBooking(cancelMatch[1]);
        return sendJson(res, 200, { booking });
      }

      if (req.method === 'GET' && serveStatic(pathname, res)) {
        return;
      }

      sendJson(res, 404, { error: 'Route not found.' });
    } catch (err) {
      const status = err.statusCode ?? 500;
      sendJson(res, status, { error: err.message || 'Internal server error.' });
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT ?? 3000);
  const server = createServer();
  server.listen(port, () => {
    console.log(`Railway Reservation System listening on http://localhost:${port}`);
  });
}
