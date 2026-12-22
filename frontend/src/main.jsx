import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/archivo/wdth.css'
import './styles/fonts.css'
import './styles/tokens.css'
import './styles/base.css'
import App from './App.jsx'
import { createQueryClient } from './api/queryClient.js'
import { createAppRouter } from './routes.jsx'
import { startSmoothScroll } from './lib/smoothScroll.js'

// Weighted scrolling on desktops (C9; OD-31 says how to turn it off)
startSmoothScroll()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App router={createAppRouter()} queryClient={createQueryClient()} />
  </StrictMode>,
)
