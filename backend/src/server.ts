import http from 'http';
import { assertSingleNodeRuntime, env } from './config/env.js';
import { prisma } from './config/prisma.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';
import { createProcessLifecycle } from './utils/processLifecycle.js';
import { initRealtime } from './realtime/realtimeEmitter.js';
import { startSubscriptionScheduler } from './modules/subscription-lifecycle/lifecycle.scheduler.js';

assertSingleNodeRuntime(process.env);

const app = createApp();
const server = http.createServer(app);
const io = initRealtime(server);

server.listen(env.PORT, () => {
  logger.info(`🚀 ServeQR Backend + Socket.IO running on http://localhost:${env.PORT}${env.API_PREFIX}`);
});

const stopSubscriptionScheduler = startSubscriptionScheduler();

const lifecycle = createProcessLifecycle({
  closeIo: () =>
    new Promise<void>((resolve) => {
      io.close(() => resolve());
    }),
  closeServer: () =>
    new Promise<void>((resolve, reject) => {
      stopSubscriptionScheduler();
      server.close((err) => (err ? reject(err) : resolve()));
    }),
  disconnectDb: () => prisma.$disconnect(),
  exit: (code) => process.exit(code),
  logger,
  timeoutMs: 10_000,
});

process.on('SIGTERM', () => void lifecycle.shutdown('SIGTERM', 0));
process.on('SIGINT', () => void lifecycle.shutdown('SIGINT', 0));
process.on('unhandledRejection', (reason) => lifecycle.handleFatalError('unhandledRejection', reason));
process.on('uncaughtException', (err) => lifecycle.handleFatalError('uncaughtException', err));

export { app, server, io };
