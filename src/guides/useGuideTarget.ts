import { useEffect, useState } from 'react'
import classes from './Guides.module.css'

export function useGuideTarget(anchor: string, enabled: boolean) {
  const [target, setTarget] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!enabled) return
    let highlighted: HTMLElement | null = null
    const unmark = (element: HTMLElement | null) => {
      element?.classList.remove(classes.highlight)
      element?.removeAttribute('data-guide-highlight')
    }
    const find = () => {
      const element = document.querySelector<HTMLElement>(`[data-guide="${anchor}"]`)
      const rect = element?.getBoundingClientRect()
      const next = element && !element.closest('[hidden], [inert], [aria-hidden="true"]') && rect && rect.width > 0 && rect.height > 0 && getComputedStyle(element).visibility !== 'hidden' ? element : null
      if (highlighted !== next) {
        unmark(highlighted)
        highlighted = next
        next?.classList.add(classes.highlight)
        next?.setAttribute('data-guide-highlight', 'true')
        if (next && rect && (rect.top < 0 || rect.bottom > window.innerHeight)) next.scrollIntoView({ block: 'center' })
      }
      setTarget((current) => current === next ? current : next)
    }
    find()
    const observer = new MutationObserver(find)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-guide', 'hidden', 'aria-hidden', 'inert', 'style'] })
    return () => {
      observer.disconnect()
      unmark(highlighted)
    }
  }, [anchor, enabled])
  return enabled && target?.isConnected && target.dataset.guide === anchor ? target : null
}

// Don't put tips above application dialogs or intercept Escape while another dialog is being used.
export function useModalOpen() {
  const [opened, setOpened] = useState(false)
  useEffect(() => {
    const check = () => setOpened([...document.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]')]
      .some((element) => element.getBoundingClientRect().width > 0))
    check()
    const observer = new MutationObserver(check)
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-modal', 'style'] })
    return () => observer.disconnect()
  }, [])
  return opened
}
