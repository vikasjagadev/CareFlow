import http from 'node:http';
import { Server as SocketIOServer } from 'socket.io';
import { connectDatabase } from './config/db.js';
import { buildSnapshot, createApp } from './app.js';

const BASE_PORT = Number(process.env.PORT || 3001);

function listenWithFallback(httpServer, port, maxAttempts = 10) {
  return new Promise((resolve, reject) => {
    let currentPort = port;
    let attempts = 0;

    const onError = (err) => {
      if (err.code === 'EADDRINUSE' && attempts < maxAttempts) {
        attempts += 1;
        console.warn(`Port ${currentPort} is already in use; trying ${currentPort + 1}...`);
        currentPort += 1;
        httpServer.listen(currentPort);
      } else {
        httpServer.removeListener('error', onError);
        reject(err);
      }
    };

    httpServer.on('error', onError);
    httpServer.listen(currentPort, () => {
      httpServer.removeListener('error', onError);
      resolve(currentPort);
    });
  });
}

async function main() {
  await connectDatabase();

  const httpServer = http.createServer();
  const io = new SocketIOServer(httpServer, {
    cors: { origin: '*' },
  });

  io.on('connection', async (socket) => {
    try {
      socket.emit('snapshot', await buildSnapshot());
    } catch {
      // ignore initial emit error
    }
  });

  const app = createApp(io);
  httpServer.on('request', app);

  const boundPort = await listenWithFallback(httpServer, BASE_PORT);
  console.log(
    `CareFlow server (Express + Mongoose + Socket.IO) running on http://localhost:${boundPort}`
  );
}

main().catch((err) => {
  console.error('Failed to start CareFlow server:', err);
  process.exit(1);
});
