import { forwardRef } from 'react'

const group = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.')

export const GuaraniInput = forwardRef(function GuaraniInput({ value, onAmount, ...props }, ref) {
  function edit(event) {
    const el = event.currentTarget
    const text = el.value
    if (!/^[\d.\s]*$/.test(text)) { el.value = group(String(value ?? '')); return }
    const digits = text.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
    if (digits.length > 12) { el.value = group(String(value ?? '')); return }
    const digitsAfter = text.slice(el.selectionEnd).replace(/\D/g, '').length
    const formatted = group(digits)
    el.value = formatted
    let caret = formatted.length
    for (let remaining = digitsAfter; caret > 0 && remaining; ) {
      if (formatted[--caret] !== '.') remaining--
    }
    el.setSelectionRange(caret, caret)
    onAmount(digits)
  }
  function skipSeparator(event) {
    const el = event.currentTarget
    const start = el.selectionStart
    if (start !== el.selectionEnd) return
    if (event.key === 'Delete' && el.value[start] === '.') el.setSelectionRange(start, start + 2)
    if (event.key === 'Backspace' && el.value[start - 1] === '.') el.setSelectionRange(Math.max(0, start - 2), start)
  }
  return <input {...props} ref={ref} type="text" inputMode="numeric" autoComplete="off" value={group(String(value ?? ''))} onKeyDown={skipSeparator} onChange={edit} />
})
