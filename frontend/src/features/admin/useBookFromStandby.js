import { useBookingLookup } from '../../api/endpoints/admin.js'
import { fromKeyboard, useBookSheet } from './bookSheetState.jsx'

// Book from a standby entry (F7B-L, F7B-O): the sheet with the full client, the service, the day and the entry
// linked; `extra` adds the time and Teion's hold when booking into a freed slot.
export function useBookFromStandby() {
  const lookup = useBookingLookup()
  const { openBook } = useBookSheet()
  return async (entry, e, extra = {}) => {
    const instant = fromKeyboard(e)
    const { client, service } = await lookup({ clientId: entry.client.id, serviceId: entry.serviceId })
    openBook({ client, service, date: entry.preferredDate, startAt: null, holdId: null, standbyEntryId: entry.id, ...extra }, { instant })
  }
}
