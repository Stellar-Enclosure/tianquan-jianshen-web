import {runtimePermissionScope} from '../../runtimeConfig'
import {PublicOAuthError} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {Rbac3Provider, type Rbac3InitialAuthorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {snapshotContext, type PermissionSnapshotContext} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import {Button, Result, Spin} from 'antd'
import {useQueryClient} from '@tanstack/react-query'
import {createContext, type PropsWithChildren, useCallback, useContext, useEffect, useRef, useState} from 'react'
import type {AdminApiClients} from '../../api/adminApiClient'
import {resources, resourceReferences} from '../../permissions/resources'
import {gatewayAuth, subscribeAuthorizationFailure} from './gatewayAuth'
import {LoginPage} from './LoginPage'
import {SessionExit} from './AuthenticationShell'

export const CurrentAuthorizationRefreshContext = createContext<(() => Promise<void>) | null>(null)
export const useCurrentAuthorizationRefresh = () => {
  const refresh = useContext(CurrentAuthorizationRefreshContext)
  if (!refresh) throw new Error('CurrentAuthorizationProvider is required')
  return refresh
}

/** Host checks identity and the complete deployment scope before the SDK accepts a permission view. */
export const CurrentAuthorizationProvider = ({clients, children, onAuthorizationStateChange}: PropsWithChildren<{
  clients: AdminApiClients
  onAuthorizationStateChange?: (state: 'authorizing' | 'denied' | 'failed') => void
}>) => {
  const [binding, setBinding] = useState<PermissionSnapshotContext | null>(null)
  const [initialAuthorization, setInitialAuthorization] = useState<Rbac3InitialAuthorization>()
  const [phase, setPhase] = useState<'LOADING' | 'READY' | 'LOGIN' | 'FORBIDDEN' | 'FAILED'>('LOADING')
  const [error, setError] = useState<string>()
  const pending = useRef<AbortController | null>(null)
  const serial = useRef(0)
  const queryClient = useQueryClient()
  const clear = useCallback((next: 'LOGIN' | 'FORBIDDEN') => {
    serial.current += 1
    pending.current?.abort()
    queryClient.clear()
    onAuthorizationStateChange?.(next === 'FORBIDDEN' ? 'denied' : 'authorizing')
    setError(undefined)
    setBinding(null)
    setInitialAuthorization(undefined)
    setPhase(next)
  }, [queryClient, onAuthorizationStateChange])
  const load = useCallback(async () => {
    pending.current?.abort()
    const controller = new AbortController()
    pending.current = controller
    const attempt = ++serial.current
    onAuthorizationStateChange?.('authorizing')
    setBinding(null)
    setInitialAuthorization(undefined)
    setPhase('LOADING')
    setError(undefined)
    const capture = clients.authClient.context.capture(controller.signal)
    try {
      const identity = await clients.authClient.identity(capture.signal)
      capture.assertCurrent()
      if (attempt !== serial.current) return
      if (!identity) {
        clear('LOGIN')
        return
      }
      const authority = clients.authClient.authority()
      if (identity.resource !== authority.resource || authority.context !== clients.authClient.context) {
        throw new Error('权限快照与当前身份或部署范围不一致')
      }
      // The SDK handles About failures such as role activation after this host verifies the snapshot scope.
      const pendingAbout: Promise<Rbac3InitialAuthorization['about']> = clients.rbac3Client.getAbout(capture.signal).then(
        value => ({status: 'fulfilled', value}),
        reason => ({status: 'rejected', reason}),
      )
      const snapshot = await clients.rbac3Client.getPermissionSnapshot(capture.signal)
      capture.assertCurrent()
      if (attempt !== serial.current) return
      const scope = runtimePermissionScope(import.meta.env.VITE_PERMISSION_NAMESPACE, import.meta.env.VITE_PERMISSION_ENVIRONMENT)
      if (snapshot.issuer !== identity.issuer || snapshot.subject !== identity.subject || snapshot.catalogScope.tenantId !== identity.tenantId
        || snapshot.catalogScope.businessCode !== 'xingyuan' || snapshot.catalogScope.applicationCode !== 'tianquan-jianshen'
        || snapshot.catalogScope.namespaceCode !== scope.namespace
        || snapshot.catalogScope.environment !== scope.environment
        || !(Date.parse(snapshot.snapshotExpiresAt) > Date.now())) throw new Error('权限快照与当前身份或部署范围不一致')
      const about = await pendingAbout
      capture.assertCurrent()
      if (attempt !== serial.current) return
      setBinding(snapshotContext(snapshot, capture.epoch))
      setInitialAuthorization({snapshot, about})
      setPhase('READY')
    } catch (failure) {
      if (attempt !== serial.current) return
      const status = failure instanceof PublicOAuthError && failure.code === 'AUTHORIZATION_REJECTED' ? 403
        : failure instanceof PublicOAuthError && failure.code === 'AUTHORIZATION_REQUIRED' ? 401
          : (failure as {status?: number}).status
      onAuthorizationStateChange?.(status === 403 ? 'denied' : status === 401 ? 'authorizing' : 'failed')
      setPhase(status === 401 ? 'LOGIN' : status === 403 ? 'FORBIDDEN' : 'FAILED')
      setError(failure instanceof Error ? failure.message : '授权服务暂不可用')
    } finally {
      if (pending.current === controller) pending.current = null
      controller.abort()
    }
  }, [clients, clear, onAuthorizationStateChange])
  useEffect(() => {
    const unsubscribeFailure = subscribeAuthorizationFailure(status => clear(status === 401 ? 'LOGIN' : 'FORBIDDEN'))
    const unsubscribeEpoch = clients.authClient.context.subscribe(() => clear('LOGIN'))
    let active = true
    queueMicrotask(() => { if (active) void load() })
    return () => {active = false; pending.current?.abort(); serial.current += 1; unsubscribeFailure(); unsubscribeEpoch(); queryClient.clear()}
  }, [clients, clear, load, queryClient])
  if (phase === 'LOADING') return <main className="tianquan-jianshen-centered">
    <Spin size="large" description="加载当前身份与权限范围" />
  </main>
  if (phase === 'LOGIN') return gatewayAuth.isEmbedded()
    ? <Result status="warning" title="当前登录已失效" subTitle="请返回门户重新登录。" />
    : <LoginPage notice={error} onAuthorized={load} />
  if (phase === 'FORBIDDEN' || phase === 'FAILED') return <Result status={phase === 'FORBIDDEN' ? '403' : 'warning'}
    title={phase === 'FORBIDDEN' ? '当前身份无权访问' : '授权服务暂不可用'} subTitle={error}
    extra={phase === 'FORBIDDEN' && gatewayAuth.isEmbedded() ? undefined
      : [<Button key="reload" onClick={() => void load()}>重新加载</Button>, <SessionExit key="logout" />]} />
  return <CurrentAuthorizationRefreshContext.Provider value={load}>
    <Rbac3Provider client={clients.rbac3Client} binding={binding} requestContext={clients.authClient.context}
      resources={resources} resourceReferences={resourceReferences} initialAuthorization={initialAuthorization}
      onContextChange={setBinding}>{children}</Rbac3Provider>
  </CurrentAuthorizationRefreshContext.Provider>
}
