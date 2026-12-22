// oxlint-disable react/only-export-components -- the route table holds its own elements
import { Suspense, lazy } from 'react'
import { Navigate, createBrowserRouter } from 'react-router-dom'
import RequireOwner from './auth/RequireOwner.jsx'
import RequireSignedIn from './auth/RequireSignedIn.jsx'
import LayoutSkeleton from './layout/LayoutSkeleton.jsx'
import RootLayout from './layout/RootLayout.jsx'
import ConsultationPage from './pages/ConsultationPage.jsx'
import HomePage from './pages/HomePage.jsx'
import NotFound from './pages/NotFound.jsx'
import RouteError from './pages/RouteError.jsx'
import SignInPage from './pages/SignInPage.jsx'
import SignUpPage from './pages/SignUpPage.jsx'

const component = (load) => async () => ({ Component: (await load()).default })
// The admin code loads only when the owner guard lets the page render. A route-level `lazy` would
// download it as soon as the URL matched, before the guard had answered.
const AdminShell = lazy(() => import('./features/admin/AdminShell.jsx'))
const adminElement = (
  <Suspense fallback={<LayoutSkeleton />}>
    <AdminShell />
  </Suspense>
)

export const routes = [
  {
    id: 'root',
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'consultation', element: <ConsultationPage /> },
      { path: 'privacy', lazy: component(() => import('./pages/PrivacyPage.jsx')) },
      { path: 'join/:code', lazy: component(() => import('./features/join/JoinPage.jsx')) },
      { path: 'sign-in/*', element: <SignInPage /> },
      { path: 'sign-up/*', element: <SignUpPage /> },
      {
        element: <RequireSignedIn />,
        children: [
          { path: 'book', lazy: component(() => import('./features/booking/BookingPage.jsx')) },
          { path: 'book/booked/:id', lazy: component(() => import('./features/booking/BookedPage.jsx')) },
          { path: 'apply', lazy: component(() => import('./features/account/ApplyPage.jsx')) },
          {
            path: 'account',
            children: [
              { index: true, element: <Navigate to="appointments" replace /> },
              { path: 'appointments', lazy: component(() => import('./features/account/AppointmentsPage.jsx')) },
              { path: 'appointments/:id', lazy: component(() => import('./features/account/AppointmentPage.jsx')) },
              { path: 'standby', lazy: component(() => import('./features/account/StandbyPage.jsx')) },
              { path: 'profile', lazy: component(() => import('./features/account/ProfilePage.jsx')) },
              { path: '*', element: <NotFound /> },
            ],
          },
        ],
      },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    // Outside RootLayout: the admin has its own shell (Direction B).
    path: 'admin',
    errorElement: <RouteError />,
    element: <RequireSignedIn />,
    children: [
      {
        element: <RequireOwner />,
        // The index child is needed: a bare /admin would otherwise match the "admin" route alone and render nothing.
        children: [
          { index: true, element: adminElement },
          { path: '*', element: adminElement },
        ],
      },
    ],
  },
]

export function createAppRouter() {
  return createBrowserRouter(routes)
}
