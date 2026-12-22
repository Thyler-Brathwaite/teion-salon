import { useLocation, useRoutes } from 'react-router-dom'
import { useMediaQuery } from '../../lib/useMediaQuery.js'
import ActivityPage from './ActivityPage.jsx'
import AppointmentDetailPage, { AppointmentPanel } from './AppointmentDetail.jsx'
import AppointmentsPage from './AppointmentsPage.jsx'
import ClientDetailPage, { ClientPanel } from './ClientDetail.jsx'
import ClientsPage from './ClientsPage.jsx'
import { AdminNotFound } from './Placeholder.jsx'
import ProblemsPage from './ProblemsPage.jsx'
import SchedulePage from './SchedulePage.jsx'
import ServicesPage from './ServicesPage.jsx'
import StandbyPage from './StandbyPage.jsx'
import TodayPage from './TodayPage.jsx'

// The admin's own routes (F7A-B), inside the lazy admin chunk: the app's route table sends every /admin/*
// path to the shell, which matches the rest here. Route objects with useRoutes, not JSX <Routes>: react-router
// is one module, so <Routes> would add its child-to-route code to the chunk the entry shares (over budget).
// On a laptop an appointment opened from Today or the list carries that page as its background: the page stays
// behind and the appointment opens as a side panel. A direct visit, or a phone, shows it full-page.
const PAGES = [
  { index: true, element: <TodayPage /> },
  { path: 'appointments', element: <AppointmentsPage /> },
  { path: 'appointments/:id', element: <AppointmentDetailPage /> },
  { path: 'clients', element: <ClientsPage /> },
  { path: 'clients/:id', element: <ClientDetailPage /> },
  { path: 'standby', element: <StandbyPage /> },
  { path: 'schedule', element: <SchedulePage /> },
  { path: 'services', element: <ServicesPage /> },
  { path: 'activity', element: <ActivityPage /> },
  { path: 'problems', element: <ProblemsPage /> },
  { path: '*', element: <AdminNotFound /> },
]
const PANEL = [
  { path: 'appointments/:id', element: <AppointmentPanel /> },
  { path: 'clients/:id', element: <ClientPanel /> },
]

function Panel() {
  return useRoutes(PANEL)
}

export default function AdminRoutes() {
  const location = useLocation()
  const wide = useMediaQuery('(min-width: 1024px)')
  const background = wide ? location.state?.background : null
  const page = useRoutes(PAGES, background ?? location)
  return (
    <>
      {page}
      {background ? <Panel /> : null}
    </>
  )
}
