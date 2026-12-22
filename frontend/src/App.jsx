import { RouterProvider } from 'react-router-dom'
import AppProviders from './AppProviders.jsx'

export default function App({ router, queryClient }) {
  return (
    <AppProviders router={router} queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProviders>
  )
}
