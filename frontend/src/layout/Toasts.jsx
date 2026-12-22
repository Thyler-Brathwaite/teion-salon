import { useEffect, useState } from 'react'
import { ToastContainer, cssTransition } from 'react-toastify'
import '../css/layout/Toasts.css'

// 220 ms in and 160 ms out; the timings live in Toasts.css.
const Slide = cssTransition({ enter: 'toast-in', exit: 'toast-out', collapse: false })

const WIDE = '(min-width: 768px)'

function usePosition() {
  const [wide, setWide] = useState(() => window.matchMedia(WIDE).matches)
  useEffect(() => {
    const query = window.matchMedia(WIDE)
    const onChange = () => setWide(query.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])
  return wide ? 'top-right' : 'bottom-center'
}

export default function Toasts() {
  return <ToastContainer limit={3} position={usePosition()} transition={Slide} closeButton={false} icon={false} />
}
