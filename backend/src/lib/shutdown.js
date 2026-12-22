// The server's shutdown on SIGTERM/SIGINT (known issues, OPS-SHUT-02/03). It runs once: a second signal while it is
// going does nothing. It lets running jobs and an in-flight email drain finish, but never holds the exit for longer
// than drainMs; a job cut off there is recovered by its lease on the next start.
export function createShutdown({ logger, scheduler, outbox, server, problems, db, exit, drainMs = 5000 }) {
  let stopping = null;
  return function shutdown(signal) {
    if (stopping) return stopping;
    stopping = (async () => {
      logger.info({ signal }, 'shutting down');
      // allSettled: a failed email drain must not stop the wait for a running job (OPS-SHUT-05)
      const drained = Promise.allSettled([scheduler.stop(), outbox?.idle()]);
      let timer;
      const bound = new Promise((resolve) => {
        timer = setTimeout(resolve, drainMs);
        timer.unref?.();
      });
      await Promise.race([drained, bound]).catch(() => {});
      clearTimeout(timer);
      await new Promise((resolve) => {
        server.close(async () => {
          // After the last request has finished, so problems met while draining are counted too; bounded
          await problems?.stop({ timeoutMs: 3000 }).catch(() => {});
          try {
            await db.close();
          } catch (err) {
            // Logged, and the exit still happens (OPS-SHUT-04)
            logger.error({ err: { name: err?.name, message: err?.message } }, 'database close failed');
          } finally {
            exit(0);
            resolve();
          }
        });
      });
    })();
    return stopping;
  };
}
