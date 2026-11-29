import {ApiError} from '@stellar-enclosure/stellar-enclosure-web-shared'
vi.mock('../../permissions/FieldCatalog', () => ({useWritableFields: () => true, useWritableFieldKeys: () => true}))
import {TestAuthorizationProvider, createAuthorizationFixtureClient} from '../../test/authorization'
import {type Rbac3Client} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {QueryClient, QueryClientProvider} from '@tanstack/react-query'
import {cleanup, fireEvent, render, screen, waitFor} from '@testing-library/react'
import type {PropsWithChildren} from 'react'
import {afterEach, describe, expect, it, vi} from 'vitest'
import {type FeatureApiClient, FeatureApiProvider} from '../shared/FeatureApi'
import {AssignmentListPage} from './AssignmentListPage'
import {assignmentApi} from './assignment.api'
import {managementPolicyApi} from '../management-policy/managementPolicy.api'

describe('assignment pages', () => {
  afterEach(cleanup)

  it('renders assignment eligibility states and idempotent guarded actions', async () => {
    const request: FeatureApiClient['request'] = async <T,>() => [{
      assignmentId: '9007199254740999', roleId: '81', assignmentType: 'DIRECT',
      status: 'ACTIVE', validFrom: '2026-08-01T00:00:00Z', validTo: null,
      sourceType: 'MANUAL', sourceId: '7', sourceCategory: 'ADMIN_GRANT', sourceDisplayName: '陈宁管理员授权绑定',
      roleName: '审计员', roleCode: 'AUDITOR', applicationName: '审计平台', applicationCode: 'audit', version: 3,
    }] as T
    render(<AssignmentListPage userId="42" />, { wrapper: wrapper(request, ['system:role-assignment:manage']) })

    expect(await screen.findByText('审计员')).toBeInTheDocument()
    expect(screen.getByText('陈宁管理员授权绑定')).toBeInTheDocument()
    expect(screen.queryByText('9007199254740999')).not.toBeInTheDocument()
    expect(screen.getByText(/激活资格/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /暂\s*停/ })).toBeInTheDocument()
    expect(document.body.textContent).not.toMatch(/排班|轮岗|审批/)
  })

  it('hides mutation actions without permission', async () => {
    const request: FeatureApiClient['request'] = async <T,>() => [{
      assignmentId: '1', roleId: '81', assignmentType: 'DIRECT', status: 'ACTIVE',
      validFrom: '2026-08-01T00:00:00Z', validTo: null, sourceType: 'MANUAL', sourceId: '7', version: 1,
    }] as T
    render(<AssignmentListPage userId="42" />, { wrapper: wrapper(request, []) })
    await waitFor(() => expect(screen.getByText('角色资料暂不可用')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: '新增角色绑定' })).not.toBeInTheDocument()
  })

  it('keeps the role assignment workbench on the existing IAM controller contract', async () => {
    const request = vi.fn().mockResolvedValue([])
    const api = assignmentApi({request})

    await api.list('9007199254740999')
    await api.create('9007199254740999', {
      roleId: '81',
      validFrom: '2026-08-29T00:00:00Z',
      validTo: null,
      assignmentType: 'DIRECT',
      reason: 'manual',
      ticketNo: 'IAM-1',
      expectedUserAuthVersion: 3,
    }, 'idempotency-1')
    await api.change('9007199254740999', '9001', 'revoke', {
      reason: 'manual revoke',
      ticketNo: 'IAM-2',
      expectedAssignmentVersion: 1,
      expectedUserAuthVersion: 4,
    }, 'idempotency-2')

    expect(request).toHaveBeenNthCalledWith(1, '/api/tianquan-jianshen/v1/users/9007199254740999/role-assignments')
    expect(request).toHaveBeenNthCalledWith(2, '/api/tianquan-jianshen/v1/users/9007199254740999/role-assignments', expect.objectContaining({
      method: 'POST',
      headers: {'Idempotency-Key': 'idempotency-1'},
    }))
    expect(request).toHaveBeenNthCalledWith(3, '/api/tianquan-jianshen/v1/users/9007199254740999/role-assignments/9001/revoke', expect.objectContaining({
      method: 'POST',
      headers: {'Idempotency-Key': 'idempotency-2'},
    }))
  })

  it('uses the target user version for creation and refreshes it before the next mutation', async () => {
    let targetAuthVersion = 7
    const request = vi.fn(async (path: string, options?: {method?: string; body?: unknown}) => {
      if (path === '/api/tianquan-jianshen/v1/iam/users/42') {
        return {userId: '42', identitySub: 'target-user', status: 'ACTIVE', authVersion: targetAuthVersion}
      }
      if (path.endsWith('/manageable-users')) return [{userId: '42', identitySub: 'target-user'}]
      if (path.endsWith('/manageable-roles')) return [{roleId: '81', roleCode: 'AUDITOR', roleName: '审计员'}]
      if (options?.method === 'POST') {
        targetAuthVersion += 1
        return {assignmentId: 'assignment-1'}
      }
      return targetAuthVersion === 7 ? [] : [{assignmentId: 'assignment-1', roleId: '81', assignmentType: 'DIRECT', status: 'ACTIVE',
        validFrom: '2026-09-06T00:00:00Z', validTo: null, sourceType: 'MANUAL', sourceId: '7', version: 3}]
    })
    render(<AssignmentListPage userId="42" />, {wrapper: wrapper(request as FeatureApiClient['request'], ['system:role-assignment:manage'])})
    await waitFor(() => expect(screen.getByRole('button', {name: '新增角色绑定'})).toBeEnabled())
    fireEvent.click(screen.getByRole('button', {name: '新增角色绑定'}))
    expect(screen.queryByLabelText('目标用户授权版本')).not.toBeInTheDocument()
    const role = screen.getByLabelText('角色')
    await waitFor(() => expect(role).toBeEnabled())
    fireEvent.mouseDown(role)
    fireEvent.click(await screen.findByText('审计员 · AUDITOR'))
    fireEvent.change(screen.getByLabelText('生效时间'), {target: {value: '2027-09-06T13:00:00+08:00'}})
    fireEvent.change(screen.getByLabelText('绑定原因'), {target: {value: '平台例行审计'}})
    fireEvent.click(screen.getByRole('button', {name: '确认新增'}))
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      '/api/tianquan-jianshen/v1/users/42/role-assignments',
      expect.objectContaining({method: 'POST', body: expect.objectContaining({expectedUserAuthVersion: 7, validFrom: '2027-09-06T05:00:00Z'})}),
    ))
    await waitFor(() => expect(screen.getByRole('button', {name: /暂\s*停/})).toBeEnabled())
    fireEvent.click(screen.getByRole('button', {name: /暂\s*停/}))
    fireEvent.change(await screen.findByLabelText('变更原因'), {target: {value: '定期复核'}})
    fireEvent.click(await screen.findByRole('button', {name: '确认暂停'}))
    await waitFor(() => expect(request).toHaveBeenCalledWith(
      '/api/tianquan-jianshen/v1/users/42/role-assignments/assignment-1/suspend',
      expect.objectContaining({method: 'POST', body: expect.objectContaining({expectedAssignmentVersion: 3, expectedUserAuthVersion: 8, reason: '定期复核'})}),
    ))
  })

  it('reuses the frozen body and idempotency key after a lost result', async () => {
    let writes = 0
    const request = vi.fn(async (path: string, options?: {method?: string; body?: unknown; headers?: Record<string, string>}) => {
      if (path.endsWith('/manageable-users')) return [{userId: '42', identitySub: 'target-user'}]
      if (path.endsWith('/manageable-roles')) return [{roleId: '81', roleCode: 'AUDITOR', roleName: '审计员'}]
      if (path.endsWith('/iam/users/42')) return {userId: '42', identitySub: 'target-user', status: 'ACTIVE', authVersion: writes ? 8 : 7}
      if (options?.method === 'POST') {
        if (++writes === 1) throw new ApiError('timeout', 0, 'REQUEST_TIMEOUT')
        return {assignmentId: '90'}
      }
      return []
    })
    render(<AssignmentListPage userId="42" />, {wrapper: wrapper(request as FeatureApiClient['request'], ['system:role-assignment:manage'])})
    const add = await screen.findByRole('button', {name: '新增角色绑定'})
    await waitFor(() => expect(add).toBeEnabled())
    fireEvent.click(add)
    const role = screen.getByLabelText('角色')
    await waitFor(() => expect(role).toBeEnabled())
    fireEvent.mouseDown(role)
    fireEvent.click(await screen.findByText('审计员 · AUDITOR'))
    fireEvent.change(screen.getByLabelText('生效时间'), {target: {value: '2030-11-03T01:30:00-04:00'}})
    fireEvent.change(screen.getByLabelText('绑定原因'), {target: {value: '平台例行审计'}})
    fireEvent.click(screen.getByRole('button', {name: '确认新增'}))
    fireEvent.click(await screen.findByRole('button', {name: '重试原绑定请求'}))
    await waitFor(() => expect(writes).toBe(2))
    const calls = request.mock.calls.filter(([, options]) => options?.method === 'POST')
    expect(calls[0][1]).toEqual(calls[1][1])
    expect(calls[1][1]?.body).toMatchObject({expectedUserAuthVersion: 7, validFrom: '2030-11-03T05:30:00Z'})
    await waitFor(() => expect(add).toBeEnabled())
    fireEvent.click(add)
    const nextRole = await screen.findByLabelText('角色')
    await waitFor(() => expect(nextRole).toBeEnabled())
    fireEvent.mouseDown(nextRole)
    fireEvent.click(await screen.findByText('审计员 · AUDITOR'))
    fireEvent.change(screen.getByLabelText('生效时间'), {target: {value: '2031-11-03T01:30:00-04:00'}})
    fireEvent.change(screen.getByLabelText('绑定原因'), {target: {value: '平台例行审计'}})
    fireEvent.click(screen.getByRole('button', {name: '确认新增'}))
    await waitFor(() => expect(writes).toBe(3))
    const latest = request.mock.calls.filter(([, options]) => options?.method === 'POST')[2][1]
    expect(latest?.headers?.['Idempotency-Key']).not.toBe(calls[0][1]?.headers?.['Idempotency-Key'])
  })

  it('keeps assignment mutations disabled when the target user version cannot be read', async () => {
    const request: FeatureApiClient['request'] = async <T,>(path: string) => {
      if (path === '/api/tianquan-jianshen/v1/iam/users/42') throw new Error('target lookup failed')
      return [] as T
    }
    render(<AssignmentListPage userId="42" />, {wrapper: wrapper(request, ['system:role-assignment:manage'])})
    await screen.findByText('无法读取目标用户授权版本，请刷新后重试')
    expect(screen.getByRole('button', {name: '新增角色绑定'})).toBeDisabled()
  })

  it('reads manageable role applications beyond the first page from the scoped endpoint', async () => {
    const first = Array.from({length: 200}, (_, index) => ({roleId: String(index), applicationCode: 'orders'}))
    const next = [{roleId: '200', applicationCode: 'analytics'}]
    const request = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(next)
    const signal = new AbortController().signal
    const roles = await managementPolicyApi({request}).allManageableRoles(signal)
    expect(roles).toHaveLength(201)
    expect(roles.at(-1)).toEqual(next[0])
    expect(request).toHaveBeenNthCalledWith(1, '/api/tianquan-jianshen/v1/manageable-roles', {query: {page: 0, size: 200}, signal})
    expect(request).toHaveBeenNthCalledWith(2, '/api/tianquan-jianshen/v1/manageable-roles', {query: {page: 1, size: 200}, signal})
  })
})

const wrapper = (request: FeatureApiClient['request'], permissions: readonly string[]) => ({ children }: PropsWithChildren) => {
  const sdk = createAuthorizationFixtureClient({subject:'assignment-test',tenantId:'9',permissionCodes:permissions,authVersion:1,policyVersion:1}, {}) as unknown as Rbac3Client
  return (
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <TestAuthorizationProvider client={sdk}>
        <FeatureApiProvider client={{ request }}>{children}</FeatureApiProvider>
      </TestAuthorizationProvider>
    </QueryClientProvider>
  )
}
