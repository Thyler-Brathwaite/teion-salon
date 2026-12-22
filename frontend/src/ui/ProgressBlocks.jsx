// The step progress along the gold band's edge: decorative, so screen readers hear the step text instead.
// `animate` fills the blocks in turn (the Booked moment, 09 §14); CSS drops it under reduced motion.
export default function ProgressBlocks({ total, done, animate = false }) {
  return (
    <div className="progress-blocks" aria-hidden="true" data-animate={animate ? '' : undefined}>
      {Array.from({ length: total }, (_, i) => (
        <i key={i} className={i < done ? 'on' : undefined} style={{ '--i': i }} />
      ))}
    </div>
  )
}
