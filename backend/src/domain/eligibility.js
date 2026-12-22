// Whether a signed-in user may book right now, and why not (04 §8.2).
// First matching reason wins.
export function eligibilityOf({ client, window, upcomingCount, settings }) {
  const maxUpcoming = settings.maxUpcomingPerClient;
  const result = (reason, nextWindowOpensAt = null) => ({ canBook: reason === null, reason, nextWindowOpensAt, upcomingCount, maxUpcoming });

  if (!client) return result('NO_APPLICATION');
  if (client.status === 'pending') return result('PENDING');
  if (client.status === 'rejected') return result('REJECTED');
  if (client.status === 'suspended') return result('SUSPENDED');
  if (client.tier === 'new') {
    if (!window?.open) return result('NEW_CLIENT_WINDOW_CLOSED', window?.nextWindowOpensAt ?? null);
    if (!window.hasPlace) return result('LIMIT_REACHED');
  }
  if (upcomingCount >= maxUpcoming) return result('LIMIT_REACHED');
  return result(null);
}
