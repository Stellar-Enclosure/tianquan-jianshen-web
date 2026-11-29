import type {PropsWithChildren} from 'react'
import {Link} from 'react-router-dom'
import {useEmbeddedWorkbench} from '@stellar-enclosure/stellar-enclosure-web-shared'

/** The host owns embedded object tabs. Standalone links use the router. */
export const WorkbenchObjectLink = ({to, tabTitle, onActivate, children}: PropsWithChildren<{
  readonly to: string
  readonly tabTitle?: string
  readonly onActivate?: () => void
}>) => {
  const {embedded, requestNavigation} = useEmbeddedWorkbench()
  return <Link to={to} onClick={event => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return
    onActivate?.()
    if (!embedded) return
    event.preventDefault()
    requestNavigation('push', {path: to}, tabTitle ? {title: tabTitle} : undefined)
  }}>{children}</Link>
}
