// Share one bounded response across callers. A slow server selection may
// outlive our deadline. Keep the failed result until that command settles
// so concurrent probes cannot start an unbounded queue of database work.
export function createReadinessProbe(ping: () => Promise<boolean>) {
  let response: Promise<boolean> | undefined;
  let nextProbeAt = 0;
  return () => {
    if (response && performance.now() < nextProbeAt) return response;

    nextProbeAt = Infinity;
    response = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), 1500);
      const finish = (ready: boolean) => {
        clearTimeout(timer);
        nextProbeAt = performance.now() + 1000;
        resolve(ready);
      };
      void Promise.resolve()
        .then(ping)
        .then(finish, () => finish(false));
    });
    return response;
  };
}
