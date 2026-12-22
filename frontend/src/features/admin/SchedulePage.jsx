import { useId, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import PageTitle from '../../layout/PageTitle.jsx'
import ClosuresTab from './ClosuresTab.jsx'
import HoursTab from './HoursTab.jsx'
import SettingsTab from './SettingsTab.jsx'
import WindowsTab from './WindowsTab.jsx'
import { SCHEDULE_COPY as C } from './scheduleCopy.js'
import '../../css/admin/Schedule.css'

const TABS = ['hours', 'closures', 'settings', 'windows']

// Each tab's content. Drafts live in the page, so an edit survives a look at another tab (F7C1-C); leaving
// Schedule drops them.
const PANELS = { hours: HoursTab, closures: ClosuresTab, settings: SettingsTab, windows: WindowsTab }

// Schedule (F7C1-B): four tabs in the address (?tab=), each a history entry so Back returns to the last one
export default function SchedulePage() {
  const [params, setParams] = useSearchParams()
  const tab = TABS.includes(params.get('tab')) ? params.get('tab') : 'hours'
  const [drafts, setDrafts] = useState({})
  const ids = useId()
  const tabId = (key) => `${ids}-tab-${key}`
  const panelId = (key) => `${ids}-panel-${key}`
  const Panel = PANELS[tab]
  const draft = drafts[tab]
  const setDraft = (value) => setDrafts((d) => ({ ...d, [tab]: value }))

  return (
    <div className="adm-page schedule">
      <PageTitle>{C.title}</PageTitle>
      <div role="tablist" aria-label={C.tabs} className="schedule-tabs">
        {TABS.map((key) => (
          <button
            key={key}
            id={tabId(key)}
            type="button"
            role="tab"
            className="adm-chip"
            aria-selected={tab === key}
            aria-controls={tab === key ? panelId(key) : undefined}
            onClick={() => tab !== key && setParams({ tab: key })}
          >
            {C.tabNames[key]}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId(tab)} aria-labelledby={tabId(tab)} className="schedule-panel">
        {Panel ? <Panel draft={draft} setDraft={setDraft} /> : null}
      </div>
    </div>
  )
}
