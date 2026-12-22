export const queryKeys = {
  me: ['me'],
  salon: ['salon'],
  services: (kind) => ['services', kind],
  // One chair serves every service, so a booking invalidates the whole prefix (10 §8).
  availability: ['availability'],
  availabilityMonth: (serviceId, month) => ['availability', 'month', serviceId, month],
  availabilityDay: (serviceId, date) => ['availability', 'day', serviceId, date],
  myAppointment: (id) => ['me', 'appointment', id],
  // Under ['me'], so a cancel's invalidation of ['me'] reaches the lists too (F5-J)
  myAppointments: (scope, from = null, to = null) => ['me', 'appointments', scope, from, to],
  myStandby: ['me', 'standby'],
  joinCheck: (code) => ['join', code],
  // The owner's data (F7a): every key under ['admin'], so one invalidation after any owner write refreshes it all (F7A-D)
  admin: {
    all: ['admin'],
    summary: ['admin', 'summary'],
    appointments: (params, infinite) => ['admin', 'appointments', infinite ? 'pages' : 'list', params],
    appointment: (id) => ['admin', 'appointment', id],
    // One service, or several joined by commas, and the length Teion set (P1-I)
    day: (serviceIds, date, lengthMinutes = null) => ['admin', 'day', Array.isArray(serviceIds) ? serviceIds.join(',') : serviceIds, date, lengthMinutes],
    next: (serviceIds, lengthMinutes = null) => ['admin', 'next', Array.isArray(serviceIds) ? serviceIds.join(',') : serviceIds, lengthMinutes],
    services: ['admin', 'services'],
    clients: (params) => ['admin', 'clients', params],
    holds: ['admin', 'holds'],
    closures: (from, to) => ['admin', 'closures', from, to],
    hours: ['admin', 'hours'],
    audit: (id) => ['admin', 'audit', 'appointment', id],
    // F7b
    problems: ['admin', 'problems'],
    freed: ['admin', 'freed'],
    client: (id) => ['admin', 'client', id],
    clientHistory: (id, scope) => ['admin', 'client', id, 'history', scope],
    standby: (params) => ['admin', 'standby', params],
    candidates: (appointmentId) => ['admin', 'candidates', appointmentId],
    // F7c part 1
    settings: ['admin', 'settings'],
    windows: ['admin', 'windows'],
    regularsLink: ['admin', 'regulars-link'],
    activity: (params) => ['admin', 'activity', params],
  },
}
