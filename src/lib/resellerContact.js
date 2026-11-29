import { whatsappNumber } from './utils'

export function contactLink(message = '') {
  const number = whatsappNumber.replace(/[\s()+-]/g, '')
  if (!/^[1-9]\d{6,14}$/.test(number)) return null
  return `https://wa.me/${number}${message ? '?text=' + encodeURIComponent(message) : ''}`
}
