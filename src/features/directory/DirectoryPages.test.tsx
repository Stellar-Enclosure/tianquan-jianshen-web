const fieldAccess = vi.hoisted(() => ({writable: vi.fn<(...groups: string[]) => boolean>(() => true)}))
vi.mock('../../permissions/FieldCatalog', () => ({
  useWritableFields: fieldAccess.writable,
  useWritableFieldKeys: () => true,
}))
import {TestAuthorizationProvider, createAuthorizationFixtureClient} from '../../test/authorization'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {type Rbac3Client} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {act, fireEvent, render, screen, waitFor, within} from '@testing-library/react'
import type {PropsWithChildren} from 'react'
import {MemoryRouter} from 'react-router-dom'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {type FeatureApiClient, FeatureApiProvider} from '../shared/FeatureApi'
import {OrgPositionSnapshotPage} from './OrgPositionSnapshotPage'
import {UserDirectoryPage} from './UserDirectoryPage'
import {directoryApi} from './directory.api'

const member = {
  userId: '9007199254740999', username: 'alice', realName: '陈宁', displayName: 'Alice',
  mobile: '+8618600000001', employeeNo: '0000000000010001', companyName: '星垣', departmentName: '平台组',
  departmentPath: '星垣 / 产品研发中心 / 研发部 / 平台组', positionName: '平台工程师',
  status: 'ACTIVE', authVersion: 3, directorySnapshotVersion: 11, roleBindingCount: 2,
}
const organizations = [
  {orgUnitId: '17', type: 'ORG', name: '星垣', path: '星垣', parentId: null},
  {orgUnitId: '18', type: 'DEPT', name: '产品研发中心', path: '星垣 / 产品研发中心', parentId: '17'},
  {orgUnitId: '20', type: 'DEPT', name: '研发部', path: '星垣 / 产品研发中心 / 研发部', parentId: '18'},
  {orgUnitId: '19', type: 'DEPT', name: '平台组', path: member.departmentPath, parentId: '20'},
]

const withPermissions = (permissions: readonly string[], request?: FeatureApiClient['request']) => ({children}: PropsWithChildren) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const sdk = createAuthorizationFixtureClient({subject:'directory-test',tenantId:'42',permissionCodes:permissions,authVersion:1,policyVersion:1}, {}) as unknown as Rbac3Client
  const api: FeatureApiClient = {
    request: request ?? (async <T,>(path: string) => (path.endsWith('/users')
      ? {items: [member], page: 0, size: 20, total: 1}
      : path.endsWith('/personnel-options') ? {organizations: [], positions: []}
        : path.endsWith('/organizations') || path.endsWith('/positions') ? []
          : path.includes('/users/') ? member
            : {snapshotId: '500', outcome: 'ACTIVATED', counts: {}, affectedUserCount: 1}) as T),
  }
  return (
    <QueryClientProvider client={queryClient}>
        <TestAuthorizationProvider client={sdk}>
        <FeatureApiProvider client={api}><MemoryRouter>{children}</MemoryRouter></FeatureApiProvider>
      </TestAuthorizationProvider>
    </QueryClientProvider>
  )
}

const wrapper = withPermissions(['system:user:read', 'system:directory:sync'])

afterEach(() => {fieldAccess.writable.mockReset().mockReturnValue(true)})

describe('directory pages', () => {
  it('opens the existing assignment route with the exact string user id', async () => {
    render(<UserDirectoryPage initialUserId="9007199254740999" />, {
      wrapper: withPermissions(['system:user:read', 'system:role-assignment:read']),
    })
    expect(await screen.findByRole('link', {name: '角色绑定'}))
      .toHaveAttribute('href', '/iam/users/9007199254740999/role-assignments')
  })

  it('maps organization and position reads to their IAM controller paths', async () => {
    const request = vi.fn().mockResolvedValue([])
    const api = directoryApi({request})

    await api.organizations('1001')
    await api.positions('1001')
    await api.user('9007199254740999')
    await api.users({query: 'alice', status: 'ACTIVE', page: 0, size: 20})
    await api.createUser({identitySub: 'alice', status: 'ACTIVE'})
    await api.updateUser('9007199254740999', {identitySub: 'alice-2', expectedAuthVersion: 3})
    await api.changeUserStatus('9007199254740999', {status: 'LOCKED', reason: '安全审查', expectedAuthVersion: 4})
    await api.deleteUser('9007199254740999', 5)
    await api.organizationAssignments('9007199254740999')
    await api.positionAssignments('9007199254740999')
    await api.submitSnapshot({
      providerCode: 'directory-provider',
      snapshotVersion: 1,
      checksum: 'checksum-1',
      generatedAt: '2026-08-27T01:00:00Z',
      payload: {organizations: [], positions: [], users: []},
    })

    expect(request).toHaveBeenNthCalledWith(1, '/api/tianquan-jianshen/v1/iam/organizations', {query: {parentId: '1001'}})
    expect(request).toHaveBeenNthCalledWith(2, '/api/tianquan-jianshen/v1/iam/positions', {query: {orgUnitId: '1001'}})
    expect(request).toHaveBeenNthCalledWith(3, '/api/tianquan-jianshen/v1/iam/users/9007199254740999')
    expect(request).toHaveBeenNthCalledWith(4, '/api/tianquan-jianshen/v1/iam/users', expect.objectContaining({query: {query: 'alice', status: 'ACTIVE', page: 0, size: 20}}))
    expect(request).toHaveBeenNthCalledWith(5, '/api/tianquan-jianshen/v1/iam/users', expect.objectContaining({method: 'POST'}))
    expect(request).toHaveBeenNthCalledWith(6, '/api/tianquan-jianshen/v1/iam/users/9007199254740999', expect.objectContaining({method: 'PUT'}))
    expect(request).toHaveBeenNthCalledWith(7, '/api/tianquan-jianshen/v1/iam/users/9007199254740999/status', expect.objectContaining({method: 'PUT'}))
    expect(request).toHaveBeenNthCalledWith(8, '/api/tianquan-jianshen/v1/iam/users/9007199254740999', {method: 'DELETE', query: {expectedAuthVersion: 5}})
    expect(request).toHaveBeenNthCalledWith(9, '/api/tianquan-jianshen/v1/iam/users/9007199254740999/organizations')
    expect(request).toHaveBeenNthCalledWith(10, '/api/tianquan-jianshen/v1/iam/users/9007199254740999/positions')
    expect(request).toHaveBeenNthCalledWith(11, '/api/tianquan-jianshen/v1/internal/directory-snapshots', expect.objectContaining({method: 'POST'}))
  })

  it('renders the member profile with a zero-padded employee number and without internal keys', async () => {
    render(<UserDirectoryPage initialUserId="9007199254740999" />, { wrapper })

    expect(await screen.findByText(member.employeeNo)).toBeInTheDocument()
    expect(screen.getByText(member.departmentPath)).toBeInTheDocument()
    expect(screen.queryByText(member.userId)).not.toBeInTheDocument()
  })

  it('submits an explicit member query and opens a blank mobile lookup for creation', async () => {
    const request = vi.fn(async (path: string) => path.endsWith('/users')
      ? {items: [member], page: 0, size: 20, total: 1}
      : path.endsWith('/personnel-options') ? {organizations: [], positions: []} : {candidates: []})
    render(<UserDirectoryPage />, {
      wrapper: withPermissions(['system:user:read', 'system:user:manage'], request as FeatureApiClient['request']),
    })
    expect(await screen.findByText(member.employeeNo)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('关键词'), {target: {value: member.employeeNo}})
    fireEvent.click(screen.getByRole('button', {name: /^查\s*询$/}))
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      '/api/tianquan-jianshen/v1/iam/users', expect.objectContaining({query: expect.objectContaining({query: member.employeeNo})}),
    ))
    fireEvent.click(screen.getByRole('button', {name: '新增成员'}))
    expect(await screen.findByLabelText('手机号')).toHaveValue('')
    expect(screen.queryByRole('button', {name: '确认新增'})).not.toBeInTheDocument()
    expect(request.mock.calls.some(([path]) => path.endsWith('/login-account-candidates'))).toBe(false)
  })

  it('ignores a mobile candidate response after the administrator changes the input', async () => {
    let resolveLookup: (value: unknown) => void = () => {}
    const lookup = new Promise(resolve => {resolveLookup = resolve})
    const request = vi.fn(async (path: string) => {
      if (path.endsWith('/users')) return {items: [member], page: 0, size: 20, total: 1}
      if (path.endsWith('/personnel-options')) return {organizations, positions: []}
      if (path.endsWith('/login-account-candidates')) return lookup
      throw new Error('Unexpected fixture request')
    })
    render(<UserDirectoryPage />, {
      wrapper: withPermissions(['system:user:read', 'system:user:manage'], request as FeatureApiClient['request']),
    })
    fireEvent.click(await screen.findByRole('button', {name: '新增成员'}))
    const mobile = await screen.findByLabelText('手机号')
    const dialog = mobile.closest<HTMLElement>('[role="dialog"]')!
    fireEvent.change(mobile, {target: {value: '18600000001'}})
    fireEvent.click(within(dialog).getByRole('button', {name: /^搜\s*索$/}))
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      '/api/tianquan-jianshen/v1/iam/users/login-account-candidates',
      expect.objectContaining({method: 'POST', body: {mobile: '18600000001'}}),
    ))
    fireEvent.change(mobile, {target: {value: '18600000002'}})
    await act(async () => resolveLookup({candidates: [{
      identitySub: 'hidden', username: 'prior', displayName: '先前账号', mobile: '+8618600000001', availability: 'AVAILABLE',
    }]}))
    expect(within(dialog).queryByText('先前账号')).not.toBeInTheDocument()
    expect(within(dialog).queryByRole('button', {name: '确认新增'})).not.toBeInTheDocument()
  })

  it('clears a modified email override with null but omits unchanged inherited values', async () => {
    const detail = {...member, companyId: '17', departmentId: '19', email: 'person@example.test', gender: 'FEMALE'}
    const request = vi.fn(async (path: string) => path.endsWith('/personnel-options')
      ? {organizations, positions: []} : detail)
    render(<UserDirectoryPage initialUserId={member.userId} />, {
      wrapper: withPermissions(['system:user:read', 'system:user:manage'], request as FeatureApiClient['request']),
    })
    fireEvent.click(await screen.findByRole('button', {name: '编辑成员资料'}))
    const email = await screen.findByLabelText('邮箱')
    const dialog = email.closest<HTMLElement>('[role="dialog"]')!
    fireEvent.change(email, {target: {value: ''}})
    fireEvent.click(within(dialog).getByRole('button', {name: '保存资料'}))
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      '/api/tianquan-jianshen/v1/iam/users/' + member.userId + '/profile',
      {method: 'PUT', body: {
        realName: member.realName, companyId: '17', departmentId: '19', positionId: null,
        email: null, expectedAuthVersion: 3,
      }},
    ))
  })

  it('does not submit a profile when member resource permission exists but its field policy is unavailable', async () => {
    fieldAccess.writable.mockImplementation((...groups) => !groups.includes('UpdateUserProfileDTO'))
    const detail = {...member, companyId: '17', departmentId: '19', email: 'person@example.test'}
    const request = vi.fn<(path: string, options?: {method?: string}) => Promise<unknown>>(
      async path => path.endsWith('/personnel-options') ? {organizations, positions: []} : detail,
    )
    render(<UserDirectoryPage initialUserId={member.userId} />, {
      wrapper: withPermissions(['system:user:read', 'system:user:manage'], request as FeatureApiClient['request']),
    })
    fireEvent.click(await screen.findByRole('button', {name: '编辑成员资料'}))
    const email = await screen.findByLabelText('邮箱')
    const dialog = email.closest<HTMLElement>('[role="dialog"]')!
    expect(within(dialog).getByRole('button', {name: '保存资料'})).toBeDisabled()
    await act(async () => {fireEvent.submit(email.closest('form')!)})
    expect(request.mock.calls.some(([, options]) => options?.method === 'PUT')).toBe(false)
  })

  it('states that directory snapshots are immutable versions', async () => {
    render(<OrgPositionSnapshotPage />, { wrapper })

    await waitFor(() => expect(screen.getByText(/不可变/)).toBeInTheDocument())
    expect(screen.getByRole('spinbutton', { name: '快照版本' })).toBeInTheDocument()
  })
})
