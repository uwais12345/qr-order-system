import { describe, it, expect, vi, afterEach } from 'vitest';
import pino from 'pino';
import { createProcessLifecycle } from '../../src/utils/processLifecycle.js';

describe('Process Lifecycle & Fatal Error Handling', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes Socket.IO, HTTP server, and Prisma and exits 0 on normal SIGTERM', async () => {
    const order: string[] = [];
    const exitMock = vi.fn();
    const logger = { info: vi.fn(), error: vi.fn(), fatal: vi.fn() };

    const lifecycle = createProcessLifecycle({
      closeIo: async () => {
        order.push('io');
      },
      closeServer: async () => {
        order.push('server');
      },
      disconnectDb: async () => {
        order.push('db');
      },
      exit: exitMock,
      logger,
    });

    await lifecycle.shutdown('SIGTERM', 0);

    expect(order).toEqual(['io', 'server', 'db']);
    expect(exitMock).toHaveBeenCalledWith(0);
    expect(logger.fatal).not.toHaveBeenCalled();
  });

  it('logs fatal error safely, cleans up, and exits 1 on unhandledRejection and uncaughtException', async () => {
    const exitMock = vi.fn();
    const closeIo = vi.fn(async () => {});
    const closeServer = vi.fn(async () => {});
    const disconnectDb = vi.fn(async () => {});
    const logger = { info: vi.fn(), error: vi.fn(), fatal: vi.fn() };

    const lifecycle = createProcessLifecycle({
      closeIo,
      closeServer,
      disconnectDb,
      exit: exitMock,
      logger,
    });

    lifecycle.handleFatalError('unhandledRejection', new Error('Unexpected async failure'));
    await vi.waitFor(() => expect(exitMock).toHaveBeenCalledWith(1));

    expect(logger.fatal).toHaveBeenCalledWith(
      { kind: 'unhandledRejection', errName: 'Error', errMessage: 'Unexpected async failure' },
      'Fatal process error; initiating shutdown'
    );
    expect(closeIo).toHaveBeenCalledTimes(1);
    expect(closeServer).toHaveBeenCalledTimes(1);
    expect(disconnectDb).toHaveBeenCalledTimes(1);

    // Duplicate fatal event must not trigger a second shutdown
    lifecycle.handleFatalError('uncaughtException', new Error('Secondary failure'));
    expect(closeIo).toHaveBeenCalledTimes(1);
  });

  it('forces exit 1 if graceful shutdown exceeds timeout', async () => {
    vi.useFakeTimers();
    const exitMock = vi.fn();
    const logger = { info: vi.fn(), error: vi.fn(), fatal: vi.fn() };

    const lifecycle = createProcessLifecycle({
      closeIo: () => new Promise(() => {}),
      closeServer: async () => {},
      disconnectDb: async () => {},
      exit: exitMock,
      logger,
      timeoutMs: 10_000,
    });

    void lifecycle.shutdown('SIGTERM', 0);
    await vi.advanceTimersByTimeAsync(10_000);

    expect(exitMock).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith(
      { signal: 'SIGTERM' },
      'Graceful shutdown timed out; forcing exit'
    );
  });

  it('preserves Pino logger receiver context when logging fatal errors', async () => {
    const exitMock = vi.fn();
    const pinoLogger = pino({ level: 'silent' });
    const fatalSpy = vi.spyOn(pinoLogger, 'fatal');

    const lifecycle = createProcessLifecycle({
      closeIo: async () => {},
      closeServer: async () => {},
      disconnectDb: async () => {},
      exit: exitMock,
      logger: pinoLogger,
    });

    expect(() =>
      lifecycle.handleFatalError('uncaughtException', new Error('listen EADDRINUSE: address already in use :::5000'))
    ).not.toThrow();

    await vi.waitFor(() => expect(exitMock).toHaveBeenCalledWith(1));
    expect(fatalSpy).toHaveBeenCalledWith(
      {
        kind: 'uncaughtException',
        errName: 'Error',
        errMessage: 'listen EADDRINUSE: address already in use :::5000',
      },
      'Fatal process error; initiating shutdown'
    );
  });
});
