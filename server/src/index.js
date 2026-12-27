import https from 'node:https';
import http from 'node:http';
import { HOST, PORT, UPLOAD_DIR, DB_PATH, loadTls } from './config.js';
import app from './app.js';
import { initHub } from './hub.js';

const tls = loadTls();
const server = tls ? https.createServer(tls, app) : http.createServer(app);
initHub(server);

server.listen(PORT, HOST, () => {
  console.log(
    `[parallax] ${tls ? 'https' : 'http'} server listening on ${HOST}:${PORT} · db=${DB_PATH} · uploads=${UPLOAD_DIR}`
  );
});

let closing = false;
function shutdown(signal) {
  if (closing) return;
  closing = true;
  console.log(`[parallax] ${signal} received, shutting down`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 4000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

export { app, server };
