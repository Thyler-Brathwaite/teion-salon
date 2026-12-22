// The status of an appointment in words (12 §7, F5-D).
export const STATUS_WORDS = { confirmed: 'Confirmed', cancelled: 'Cancelled', completed: 'Completed', no_show: 'Missed' }

export const statusWord = (status) => STATUS_WORDS[status] ?? status
