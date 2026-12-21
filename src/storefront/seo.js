import { useEffect } from 'react'
import { renderHead } from './metadata.js'

// Leave server metadata intact until the client has loaded the same route.
export function useStoreSeo(page, pendingUrl = '') {
  const head = page ? renderHead(page) : ''
  useEffect(() => {
    if (!head && document.head.querySelector('link[rel="canonical"]')?.href === pendingUrl) return
    const template = document.createElement('template')
    template.innerHTML = head
    document.head.querySelectorAll('[data-store-seo]').forEach(node => node.remove())
    document.head.append(template.content)
  }, [head, pendingUrl])
}
