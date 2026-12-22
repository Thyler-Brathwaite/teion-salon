import { useLayoutEffect } from 'react'

// Direction B (OD-32): on desktops the gallery wall is one row that slides sideways while its scene holds
// (Gallery.css). The slide, and the scene's extra length, are exactly how much wider the wall is than the
// stage's content box; this writes that to the scene's --wall-overflow, in px, whenever either changes size.
// Outside the scene the wall is as wide as the stage, so the value is 0 and nothing reads it anyway.
// It measures in a layout effect, before <ScrollRestoration>'s (which comes later in the tree): Back restores
// the reader's place on a page that already has the scene's full length, not one clamped short of it.
export default function useWallOverflow(sceneRef, stageRef, wallRef) {
  useLayoutEffect(() => {
    const scene = sceneRef.current
    const stage = stageRef.current
    const wall = wallRef.current
    if (!scene || !stage || !wall || typeof ResizeObserver === 'undefined') return undefined
    const measure = () => {
      const cs = getComputedStyle(stage)
      const content = stage.clientWidth - parseFloat(cs.paddingLeft || 0) - parseFloat(cs.paddingRight || 0)
      scene.style.setProperty('--wall-overflow', `${Math.max(0, Math.round(wall.offsetWidth - content))}px`)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(stage)
    observer.observe(wall)
    measure()
    return () => observer.disconnect()
  }, [sceneRef, stageRef, wallRef])
}
