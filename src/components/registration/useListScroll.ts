import { useEffect, type RefObject } from 'react'

/** Scroll behavior shared by the lists that open under an input. */
export function useListScroll(
  open: boolean,
  active: number,
  rootRef: RefObject<HTMLDivElement | null>,
  listRef: RefObject<HTMLUListElement | null>,
) {
  // The input moves to the top so the on-screen keyboard leaves the list visible.
  // The keyboard resizes the viewport after focus, hence the second scroll.
  useEffect(() => {
    if (!open) return
    const show = () => rootRef.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    show()
    window.visualViewport?.addEventListener('resize', show)
    return () => window.visualViewport?.removeEventListener('resize', show)
  }, [open, rootRef])

  useEffect(() => {
    const list = listRef.current
    const row = list?.children[active] as HTMLElement | undefined
    if (!list || !row) return
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight
    }
  }, [open, active, listRef])
}
