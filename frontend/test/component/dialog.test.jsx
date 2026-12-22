import { describe, it, expect, vi } from 'vitest'
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import Dialog from '../../src/ui/Dialog.jsx'

describe('ui/Dialog (F5-I)', () => {
  it('opens as a modal named by its heading, and Esc calls onClose', async () => {
    const onClose = vi.fn()
    const showModal = vi.spyOn(HTMLDialogElement.prototype, 'showModal')
    render(
      <Dialog open onClose={onClose} labelledBy="t">
        <h2 id="t">Cancel this appointment?</h2>
        <button type="button">Keep appointment</button>
      </Dialog>,
    )
    expect(showModal).toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: 'Cancel this appointment?' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalled()
  })

  it('closes when open becomes false', () => {
    const { rerender } = render(<Dialog open onClose={() => {}} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    rerender(<Dialog open={false} onClose={() => {}} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    expect(document.querySelector('dialog').hasAttribute('open')).toBe(false)
  })

  it('a click inside the sheet, on its padding, does not close it; a click outside does', async () => {
    const onClose = vi.fn()
    render(<Dialog open onClose={onClose} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    const d = document.querySelector('dialog')
    d.getBoundingClientRect = () => ({ left: 0, top: 400, right: 390, bottom: 844, width: 390, height: 444 })
    fireEvent.click(d, { clientX: 10, clientY: 830 })
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.click(d, { clientX: 10, clientY: 100 })
    expect(onClose).toHaveBeenCalled()
  })
})

describe('ui/Dialog panel variant (F7A-H, F7A-M)', () => {
  it('the panel variant is an admin side panel: its own class, no customer field', () => {
    render(<Dialog open variant="panel" onClose={() => {}} labelledBy="t"><h2 id="t">Book an appointment</h2></Dialog>)
    const d = screen.getByRole('dialog', { name: 'Book an appointment' })
    expect(d).toHaveClass('dialog--panel')
    expect(d).not.toHaveAttribute('data-field')
  })

  it('the default stays a customer card on bone', () => {
    render(<Dialog open onClose={() => {}} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    expect(document.querySelector('dialog')).toHaveAttribute('data-field', 'bone')
    expect(document.querySelector('dialog')).not.toHaveClass('dialog--panel')
  })

  it('instant marks the dialog so it opens and closes without motion', () => {
    const { rerender } = render(<Dialog open instant variant="panel" onClose={() => {}} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    expect(document.querySelector('dialog')).toHaveAttribute('data-instant')
    rerender(<Dialog open variant="panel" onClose={() => {}} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    expect(document.querySelector('dialog')).not.toHaveAttribute('data-instant')
  })

  it('Escape is reported before the close, so the caller can close without motion', async () => {
    const order = []
    render(<Dialog open variant="panel" onEscape={() => order.push('escape')} onClose={() => order.push('close')} labelledBy="t"><h2 id="t">T</h2></Dialog>)
    await userEvent.keyboard('{Escape}')
    expect(order).toEqual(['escape', 'close'])
  })
})

describe('ui/Dialog nested (final review, Important 1)', () => {
  it("an inner dialog's close and Esc never reach the outer dialog's handlers", async () => {
    const outerClose = vi.fn()
    const outerEscape = vi.fn()
    const { rerender } = render(
      <Dialog open variant="panel" onClose={outerClose} onEscape={outerEscape} labelledBy="o">
        <h2 id="o">Outer</h2>
        <Dialog open variant="admin" onClose={() => {}} labelledBy="i">
          <h2 id="i">Inner</h2>
        </Dialog>
      </Dialog>,
    )
    await userEvent.keyboard('{Escape}')
    rerender(
      <Dialog open variant="panel" onClose={outerClose} onEscape={outerEscape} labelledBy="o">
        <h2 id="o">Outer</h2>
        <Dialog open={false} variant="admin" onClose={() => {}} labelledBy="i">
          <h2 id="i">Inner</h2>
        </Dialog>
      </Dialog>,
    )
    expect(outerClose).not.toHaveBeenCalled()
    expect(outerEscape).not.toHaveBeenCalled()
  })
})
