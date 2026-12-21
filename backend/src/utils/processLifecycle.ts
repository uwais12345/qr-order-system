export interface ShutdownDependencies {
  closeIo: () => Promise<void>;
  closeServer: () => Promise<void>;
  disconnectDb: () => Promise<void>;
  exit: (code: number) => void;
  logger: {
    info: (obj: Record<string, unknown>, msg: string) => void;
    error: (obj: Record<string, unknown> | string, msg?: string) => void;
    fatal?: (obj: Record<string, unknown>, msg: string) => void;
  };
  timeoutMs?: number;
}

export function extractSafeErrorSummary(reason: unknown): { errName: string; errMessage: string } {
  if (reason instanceof Error) {
    return {
      errName: reason.name || 'Error',
      errMessage: reason.message || 'Unexpected process error',
    };
  }
  return {
    errName: typeof reason,
    errMessage: typeof reason === 'string' ? reason.slice(0, 200) : 'Non-error rejection',
  };
}

export function createProcessLifecycle(deps: ShutdownDependencies) {
  let isShuttingDown = false;
  const timeoutMs = deps.timeoutMs ?? 10_000;

  async function shutdown(signal: string, exitCode = 0): Promise<void> {
    if (isShuttingDown) return;
    isShuttingDown = true;

    deps.logger.info({ signal, exitCode }, 'Graceful shutdown initiated');

    const forceExitTimer = setTimeout(() => {
      deps.logger.error({ signal }, 'Graceful shutdown timed out; forcing exit');
      deps.exit(1);
    }, timeoutMs);
    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }

    try {
      await deps.closeIo();
      await deps.closeServer();
      await deps.disconnectDb();
      clearTimeout(forceExitTimer);
      deps.logger.info({ signal, exitCode }, 'ServeQR Backend shut down cleanly');
      deps.exit(exitCode);
    } catch (error) {
      clearTimeout(forceExitTimer);
      deps.logger.error({ err: error, signal }, 'Error during graceful shutdown');
      deps.exit(1);
    }
  }

  function handleFatalError(kind: 'unhandledRejection' | 'uncaughtException', reason: unknown): void {
    const summary = extractSafeErrorSummary(reason);
    if (typeof deps.logger.fatal === 'function') {
      deps.logger.fatal({ kind, ...summary }, 'Fatal process error; initiating shutdown');
    } else {
      deps.logger.error({ kind, ...summary }, 'Fatal process error; initiating shutdown');
    }
    void shutdown(kind, 1);
  }

  return {
    shutdown,
    handleFatalError,
    isShuttingDown: () => isShuttingDown,
  };
}
