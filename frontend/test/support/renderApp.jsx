import { render } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter } from 'react-router-dom'
import App from '../../src/App.jsx'
import { createQueryClient } from '../../src/api/queryClient.js'
import { routes } from '../../src/routes.jsx'

// userOptions go to userEvent.setup, e.g. { advanceTimers: vi.advanceTimersByTime } with fake timers.
export function renderApp(path, { routes: customRoutes, userOptions } = {}) {
  const router = createMemoryRouter(customRoutes ?? routes, { initialEntries: [path] })
  const queryClient = createQueryClient()
  const user = userEvent.setup(userOptions)
  render(<App router={router} queryClient={queryClient} />)
  return { router, queryClient, user }
}
