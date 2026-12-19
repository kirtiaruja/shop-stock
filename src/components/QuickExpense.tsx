import { createPortal } from 'react-dom'
import ExpenseForm from './ExpenseForm'
import { Modal } from './ui'

/** "Add expense" from the top bar, on any page. */
export default function QuickExpense({ open, onClose }: { open: boolean; onClose: () => void }) {
  // on the page itself, so the top bar's blur effect doesn't clip the window
  return createPortal(
    <Modal open={open} onClose={onClose} title="Add expense">
      {open && <ExpenseForm autoFocus onSaved={onClose} />}
    </Modal>,
    document.body,
  )
}
