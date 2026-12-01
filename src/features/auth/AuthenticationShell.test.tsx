vi.mock('../../permissions/FieldCatalog', () => ({useWritableFields: () => true, useWritableFieldKeys: () => true}))
import {permissionSnapshotFixture, TestAuthorizationProvider} from '../../test/authorization'
import {type Rbac3AboutView, type Rbac3Client, Rbac3RequestError} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {act, fireEvent, render, screen, waitFor} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {AuthenticationShell} from './AuthenticationShell'
import {gatewayAuth} from './gatewayAuth'
import {CurrentAuthorizationProvider} from './CurrentAuthorizationProvider'
import {createAdminApiClients} from '../../api/adminApiClient'
import {AuthRequestContext} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import type {PermissionSnapshot} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'

describe('authentication shell', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('offers unified SSO without local username, password, or token fields', async () => {
    const client = {
        getAbout: async () => {
        throw new Rbac3RequestError({
          status: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'login',
          retryable: false,
        })
      },
    } as unknown as Rbac3Client
    render(
      <MemoryRouter>
          <TestAuthorizationProvider client={client}>
          <AuthenticationShell><div>READY CONTENT</div></AuthenticationShell>
        </TestAuthorizationProvider>
      </MemoryRouter>,
    )

    expect(await screen.findByRole('button', { name: '使用统一身份登录' }))
      .toBeInTheDocument()
    expect(screen.queryByLabelText('Username')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('Password')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('用户名')).not.toBeInTheDocument()
    expect(screen.queryByLabelText('密码')).not.toBeInTheDocument()
    expect(screen.queryByLabelText(/Token/)).not.toBeInTheDocument()
  })

  it('starts the configured OIDC flow from the sign-in action', async () => {
    const client = {
      getAbout: async () => {
        throw new Rbac3RequestError({
          status: 401,
          code: 'AUTHENTICATION_REQUIRED',
          message: 'login',
          retryable: false,
        })
      },
    } as unknown as Rbac3Client
    const login = vi.spyOn(gatewayAuth, 'login').mockResolvedValue(false)
    render(
      <MemoryRouter>
        <TestAuthorizationProvider client={client}>
          <AuthenticationShell><div>READY CONTENT</div></AuthenticationShell>
        </TestAuthorizationProvider>
      </MemoryRouter>,
    )

    fireEvent.click(await screen.findByRole('button', {name: '使用统一身份登录'}))

    expect(login).toHaveBeenCalledWith('/', {signal: expect.any(AbortSignal)})
  })

  it('calls both APIs at the fixed Resource origin with the same Bearer and no cookie', async () => {
    const snapshot = permissionSnapshotFixture()
    const feature = {health: 'ready'}
    const fetcher = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({success: true, data: snapshot}))
      .mockResolvedValueOnce(Response.json({success: true, data: feature}))
    const {clients} = createFixtureClients(fetcher)
    await expect(clients.rbac3Client.getPermissionSnapshot()).resolves.toEqual(snapshot)
    await expect(clients.featureClient.request('/api/v1/example')).resolves.toEqual(feature)
    expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
      'https://jianshen.example.invalid/api/v1/authorization/effective-permissions',
      'https://jianshen.example.invalid/api/v1/example',
    ])
    for (const [, options] of fetcher.mock.calls) {
      expect(options?.credentials).toBe('omit')
      expect(options?.redirect).toBe('error')
      expect(new Headers(options?.headers).get('Authorization')).toBe('Bearer fixture-access')
    }
  })

  it('loads About and permissions together exactly once before showing authorized content', async () => {
    vi.stubEnv('VITE_PERMISSION_NAMESPACE', 'default')
    vi.stubEnv('VITE_PERMISSION_ENVIRONMENT', 'test')
    const snapshot = permissionSnapshotFixture()
    let resolveSnapshot!: (value: PermissionSnapshot) => void
    const pending = new Promise<PermissionSnapshot>(resolve => {resolveSnapshot = resolve})
    const {clients} = createFixtureClients(vi.fn())
    const loadPermissions = vi.spyOn(clients.rbac3Client, 'getPermissionSnapshot').mockReturnValue(pending)
    const loadAbout = vi.spyOn(clients.rbac3Client, 'getAbout').mockResolvedValue(aboutFixture(snapshot))
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <CurrentAuthorizationProvider clients={clients}>
        <AuthenticationShell><div>READY CONTENT</div></AuthenticationShell>
      </CurrentAuthorizationProvider>
    </QueryClientProvider></MemoryRouter>)

    await waitFor(() => expect(loadAbout).toHaveBeenCalledOnce())
    expect(loadPermissions).toHaveBeenCalledOnce()
    expect(screen.queryByText('READY CONTENT')).not.toBeInTheDocument()
    await act(async () => {resolveSnapshot(snapshot); await pending})
    expect(await screen.findByText('READY CONTENT')).toBeInTheDocument()
    expect(loadPermissions).toHaveBeenCalledOnce()
    expect(loadAbout).toHaveBeenCalledOnce()
  })

  it('discards an old bootstrap and clears the query cache when the authorization epoch changes', async () => {
    vi.stubEnv('VITE_PERMISSION_NAMESPACE', 'default')
    vi.stubEnv('VITE_PERMISSION_ENVIRONMENT', 'test')
    let release!: (value: PermissionSnapshot) => void
    const pending = new Promise<PermissionSnapshot>(resolve => {release = resolve})
    const {clients, context} = createFixtureClients(vi.fn())
    const load = vi.spyOn(clients.rbac3Client, 'getPermissionSnapshot').mockReturnValue(pending)
    vi.spyOn(clients.rbac3Client, 'getAbout').mockResolvedValue(aboutFixture(permissionSnapshotFixture()))
    const queryClient = new QueryClient()
    queryClient.setQueryData(['previous-users'], ['fixture-user'])
    render(<MemoryRouter><QueryClientProvider client={queryClient}>
      <CurrentAuthorizationProvider clients={clients}><div>READY CONTENT</div></CurrentAuthorizationProvider>
    </QueryClientProvider></MemoryRouter>)
    await waitFor(() => expect(load).toHaveBeenCalledOnce())

    await act(async () => {
      context.invalidate()
      release(permissionSnapshotFixture())
      await pending
    })
    expect(load.mock.lastCall?.[0]?.aborted).toBe(true)
    expect(queryClient.getQueryData(['previous-users'])).toBeUndefined()
    expect(screen.queryByText('READY CONTENT')).not.toBeInTheDocument()
    expect(screen.getByRole('button', {name: '使用统一身份登录'})).toBeInTheDocument()
  })

  it('does not renew while idle and reloads the current permission binding only after clicking refresh', async () => {
    vi.useFakeTimers({toFake: ['Date', 'setTimeout', 'clearTimeout']})
    vi.stubEnv('VITE_PERMISSION_NAMESPACE', 'default')
    vi.stubEnv('VITE_PERMISSION_ENVIRONMENT', 'test')
    const first = permissionSnapshotFixture()
    const {clients} = createFixtureClients(vi.fn())
    const loadPermissions = vi.spyOn(clients.rbac3Client, 'getPermissionSnapshot')
      .mockResolvedValueOnce(first)
      .mockImplementation(async () => permissionSnapshotFixture({authVersion: 2}))
    const loadAbout = vi.spyOn(clients.rbac3Client, 'getAbout')
      .mockResolvedValueOnce(aboutFixture(first))
      .mockImplementation(async () => aboutFixture(permissionSnapshotFixture({authVersion: 2})))
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <CurrentAuthorizationProvider clients={clients}>
        <AuthenticationShell><div>READY CONTENT</div></AuthenticationShell>
      </CurrentAuthorizationProvider>
    </QueryClientProvider></MemoryRouter>)
    await act(async () => {await vi.advanceTimersByTimeAsync(0)})
    expect(screen.getByText('READY CONTENT')).toBeInTheDocument()
    expect(loadPermissions).toHaveBeenCalledOnce()
    expect(loadAbout).toHaveBeenCalledOnce()

    await act(async () => {await vi.advanceTimersByTimeAsync(120_000)})
    expect(loadPermissions).toHaveBeenCalledOnce()
    expect(loadAbout).toHaveBeenCalledOnce()
    expect(screen.getByText('权限已过期')).toBeInTheDocument()
    vi.useRealTimers()

    fireEvent.click(screen.getByRole('button', {name: '刷新权限'}))
    expect(await screen.findByText('READY CONTENT')).toBeInTheDocument()
    expect(loadPermissions).toHaveBeenCalledTimes(2)
    expect(loadAbout).toHaveBeenCalledTimes(2)
  })

  it.each(['issuer', 'tenant', 'deployment'] as const)('rejects a snapshot for another %s', async mismatch => {
    vi.stubEnv('VITE_PERMISSION_NAMESPACE', 'default')
    vi.stubEnv('VITE_PERMISSION_ENVIRONMENT', 'test')
    const {clients} = createFixtureClients(vi.fn())
    const snapshot = permissionSnapshotFixture()
    vi.spyOn(clients.rbac3Client, 'getAbout').mockResolvedValue(aboutFixture(snapshot))
    vi.spyOn(clients.rbac3Client, 'getPermissionSnapshot').mockResolvedValue({
      ...snapshot,
      issuer: mismatch === 'issuer' ? 'https://other.example.invalid' : snapshot.issuer,
      catalogScope: {...snapshot.catalogScope,
        tenantId: mismatch === 'tenant' ? '99' : '42',
        environment: mismatch === 'deployment' ? 'other' : 'test'},
    })
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <CurrentAuthorizationProvider clients={clients}><div>READY CONTENT</div></CurrentAuthorizationProvider>
    </QueryClientProvider></MemoryRouter>)
    expect(await screen.findByText('权限快照与当前身份或部署范围不一致')).toBeInTheDocument()
    expect(screen.queryByText('READY CONTENT')).not.toBeInTheDocument()
  })

  it('rejects a token for another resource before bootstrapping authorization', async () => {
    const fetcher = vi.fn()
    const {clients} = createFixtureClients(fetcher)
    const authority = clients.authClient.authority()
    vi.spyOn(clients.authClient, 'authority').mockReturnValue({...authority, resource: 'https://other.example.invalid/api'})
    render(<MemoryRouter><QueryClientProvider client={new QueryClient()}>
      <CurrentAuthorizationProvider clients={clients}><div>READY CONTENT</div></CurrentAuthorizationProvider>
    </QueryClientProvider></MemoryRouter>)

    expect(await screen.findByText('权限快照与当前身份或部署范围不一致')).toBeInTheDocument()
    expect(fetcher).not.toHaveBeenCalled()
    expect(screen.queryByText('READY CONTENT')).not.toBeInTheDocument()
  })
})

function aboutFixture(snapshot: PermissionSnapshot): Rbac3AboutView {
  return {user: {subject: snapshot.subject, tenantId: snapshot.catalogScope.tenantId, status: 'ACTIVE'},
    currentApplicationCode: snapshot.catalogScope.applicationCode, activeRoles: [],
    landingRouteCode: null, authVersion: Number(snapshot.authVersion), policyVersion: Number(snapshot.policyVersion)}
}

function createFixtureClients(fetcher: typeof fetch) {
  const context = new AuthRequestContext()
  const identity = {
    issuer: 'https://identity.example/tenants/42', subject: 'fixture-user', tenantId: '42', clientId: 'jianshen-42',
    accessExpiresAt: Date.now() + 60_000, resource: 'https://jianshen.example.invalid/resource',
  }
  const clients = createAdminApiClients({
    identity: async () => identity,
    context,
    authority: () => ({
      context, apiBaseUrl: 'https://jianshen.example.invalid', resource: identity.resource,
      authorizationHeader: () => 'Bearer fixture-access', invalidate: () => context.invalidate(),
    }),
  }, fetcher)
  return {clients, context}
}
