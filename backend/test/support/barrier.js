// Holds callers until n of them are waiting, then lets them all go. Later
// callers (e.g. a transaction retried after a write conflict) pass straight
// through, so a barrier never deadlocks a retry. If n callers never arrive
// within timeoutMs, waiting callers fail, so a test can't pass by running
// the operations one after the other.
export function createBarrier(n, { timeoutMs = 5_000 } = {}) {
  let waiting = 0;
  let open;
  let fail;
  const opened = new Promise((resolve, reject) => {
    open = resolve;
    fail = reject;
  });
  opened.catch(() => {});
  const timer = setTimeout(() => fail(new Error(`barrier: ${waiting}/${n} arrived`)), timeoutMs);
  return {
    get arrived() {
      return waiting;
    },
    wait() {
      waiting += 1;
      if (waiting >= n) {
        clearTimeout(timer);
        open();
      }
      return opened;
    },
  };
}
