import {useWritableFields} from '../../permissions/FieldCatalog'
import {ResourceGuard, useResourcePermission} from '../../permissions/ResourceGuard'
import {useRbac3Authorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Button, Form, Input, Modal, Select, Space, Table, Tag, Typography} from 'antd'
import {useRef, useState} from 'react'
import {useFeatureApi, useFeatureTenantContext} from '../shared/FeatureApi'
import {ApiError, useEmbeddedWorkbench, useWorkbenchLeaveGuard, WorkspaceList} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {permissionContextKey} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import {AssignmentEditor} from './AssignmentEditor'
import {MemberDetailDrawer} from '../directory/MemberDetailDrawer'
import {memberName, memberStatusName} from '../directory/memberDirectoryState'
import {WorkbenchObjectLink} from '../../workbench/WorkbenchObjectLink'
import {directoryApi} from '../directory/directory.api'
import {managementPolicyApi} from '../management-policy/managementPolicy.api'
import {
  assignmentApi, type AssignmentOperation, type AssignmentView,
  type ChangeAssignmentCommand, type CreateAssignmentCommand,
} from './assignment.api'

const CREATE_PERMISSION = 'tianquan-jianshen.button.AssignmentListPage.manage1'
const CHANGE_PERMISSION = 'tianquan-jianshen.button.AssignmentListPage.manage2'
const PAGE_SIZE = 20
const DIRECTORY = 'tianquan-jianshen.page.directory-users'
const STATUS_NAMES: Record<string, string> = {PENDING: '待生效', ACTIVE: '有效', SUSPENDED: '已暂停', REVOKED: '已撤销', EXPIRED: '已失效'}
const TYPE_NAMES: Record<string, string> = {DIRECT: '直接绑定', TEMPORARY: '临时绑定', AUTO: '自动绑定'}
const CHANGE_NAMES: Record<AssignmentOperation, string> = {suspend: '暂停', resume: '恢复', revoke: '撤销'}
const safeVersion = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

type Command = {kind: 'create'; body: CreateAssignmentCommand}
  | {kind: 'change'; assignmentId: string; operation: AssignmentOperation; body: ChangeAssignmentCommand}
type Attempt = Command & {idempotencyKey: string}

export interface AssignmentListPageProps {readonly userId: string}

export const AssignmentListPage = ({userId}: AssignmentListPageProps) => {
  const {status, binding} = useRbac3Authorization()
  const contextKey = status === 'READY' && binding ? permissionContextKey(binding) : null
  return <Assignments key={JSON.stringify([contextKey, userId])} contextKey={contextKey} userId={userId} />
}

const Assignments = ({userId, contextKey}: AssignmentListPageProps & {contextKey: string | null}) => {
  const {activeTabKey} = useEmbeddedWorkbench()
  const canCreate = useResourcePermission(CREATE_PERMISSION)
  const canChange = useResourcePermission(CHANGE_PERMISSION)
  const canReadDirectory = useResourcePermission(DIRECTORY)
  const {effectiveTenantId} = useFeatureTenantContext()
  const client = useFeatureApi()
  const api = assignmentApi(client)
  const users = directoryApi(client)
  const delegation = managementPolicyApi(client)
  const queryClient = useQueryClient()
  const [editorOpen, setEditorOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [application, setApplication] = useState<string>()
  const [statusFilter, setStatusFilter] = useState<string>()
  const [showMember, setShowMember] = useState(false)
  const [changeIntent, setChangeIntent] = useState<{row: AssignmentView; operation: AssignmentOperation; userVersion: number} | null>(null)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(false)
  const [page, setPage] = useState(1)
  const [unknown, setUnknown] = useState<Attempt | null>(null)
  const keys = useRef(new Map<string, string>())
  const ready = contextKey !== null && effectiveTenantId !== null
  const queryKey = ['tianquan-jianshen', 'assignments', contextKey, effectiveTenantId, userId]
  const userQueryKey = ['tianquan-jianshen', 'directory-user', contextKey, effectiveTenantId, userId]
  const query = useQuery({queryKey, queryFn: ({signal}) => api.list(userId, signal), enabled: ready})
  const targetUser = useQuery({queryKey: userQueryKey, queryFn: ({signal}) => users.user(userId, signal),
    enabled: ready && (canReadDirectory || canCreate || canChange)})
  const manageableUser = useQuery({
    queryKey: ['tianquan-jianshen', 'assignments-manageable-user', contextKey, effectiveTenantId, userId],
    queryFn: () => delegation.manageableUsers(userId),
    enabled: ready && (canCreate || canChange) && targetUser.data?.userId === userId,
  })
  const targetAllowed = manageableUser.data?.some(user => user.userId === userId) === true && !manageableUser.isError && !manageableUser.isFetching
  const manageableRoles = useQuery({
    queryKey: ['tianquan-jianshen', 'assignments-manageable-roles', contextKey, effectiveTenantId],
    queryFn: ({signal}) => delegation.allManageableRoles(signal),
    enabled: ready && canCreate && targetAllowed && editorOpen,
  })
  const userVersion = targetUser.data?.userId === userId ? targetUser.data.authVersion : undefined
  const usableVersion = safeVersion(userVersion) && !targetUser.isError && !targetUser.isFetching
  const createFields = useWritableFields('AssignRequestDTO')
  const changeFields = useWritableFields('RoleAssignmentChangeRequestDTO')
  const createAllowed = ready && canCreate && createFields && targetAllowed && targetUser.data?.status === 'ACTIVE'
  const changeAllowed = ready && canChange && changeFields && targetAllowed && targetUser.data?.status !== 'ARCHIVED'
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({queryKey}),
      queryClient.invalidateQueries({queryKey: userQueryKey}),
      queryClient.invalidateQueries({queryKey: ['tianquan-jianshen', 'directory-users']}),
    ])
  }
  const mutate = useMutation({
    mutationFn: (attempt: Attempt) => {
      if (attempt.kind === 'create' && createAllowed) return api.create(userId, attempt.body, attempt.idempotencyKey)
      if (attempt.kind === 'change' && changeAllowed) {
        return api.change(userId, attempt.assignmentId, attempt.operation, attempt.body, attempt.idempotencyKey)
      }
      throw new ApiError('当前授权范围不可执行该角色绑定操作', 403, 'AUTHORIZATION_DENIED')
    },
    retry: false,
    onSuccess: async (_result, attempt) => {
      setUnknown(null)
      if (attempt.kind === 'create') setEditorOpen(false)
      else setChangeIntent(null)
      await refresh()
    },
    onError: async (error, attempt) => {
      if (!(error instanceof ApiError) || error.retryable) setUnknown(attempt)
      else setUnknown(null)
      if (!(error instanceof ApiError) || error.retryable || error.status === 409) await refresh()
    },
  })
  const start = (command: Command) => {
    if (unknown || mutate.isPending) return
    const fingerprint = JSON.stringify(command)
    const idempotencyKey = keys.current.get(fingerprint) ?? crypto.randomUUID()
    keys.current.set(fingerprint, idempotencyKey)
    mutate.mutate({...command, idempotencyKey})
  }
  const retryUnknown = () => {
    if (unknown && !mutate.isPending && (unknown.kind === 'create' ? createAllowed : changeAllowed)) mutate.mutate(unknown)
  }
  const beginChange = (row: AssignmentView, operation: AssignmentOperation) => {
    if (!changeAllowed || !usableVersion || !safeVersion(userVersion) || !safeVersion(row.version)) return
    mutate.reset()
    setReason('')
    setReasonError(false)
    setChangeIntent({row, operation, userVersion})
  }
  const inFlight = mutate.isPending || unknown !== null
  useWorkbenchLeaveGuard(activeTabKey ?? `jianshen:assignments:${userId}`, {
    dirty: editorOpen || Boolean(changeIntent) || Boolean(unknown), pendingMutation: mutate.isPending,
  })

  const rows = query.data ?? []
  const keyword = search.trim().toLocaleLowerCase()
  const matches = rows.filter(row => (!application || row.applicationCode === application)
    && (!statusFilter || row.status === statusFilter)
    && [row.roleName, row.roleCode].some(value => !keyword || value?.toLocaleLowerCase().includes(keyword)))
  const applications = [...new Map(rows.flatMap(row => row.applicationCode
    ? [[row.applicationCode, row.applicationName || row.applicationCode] as const] : [])).entries()]
  const current = Math.min(page, Math.max(1, Math.ceil(matches.length / PAGE_SIZE)))
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  const formatter = new Intl.DateTimeFormat('zh-CN', {dateStyle: 'short', timeStyle: 'medium', timeZone: zone})
  const showTime = (value: string | null) => {
    if (value === null) return '长期'
    const parsed = new Date(value)
    return Number.isNaN(parsed.getTime()) ? value : <span title={value}>{formatter.format(parsed)}</span>
  }

  const member = targetUser.data?.userId === userId ? targetUser.data : undefined
  const intentStale = changeIntent && (changeIntent.userVersion !== userVersion
    || rows.find(row => row.assignmentId === changeIntent.row.assignmentId)?.version !== changeIntent.row.version)

  return <>
    <Space orientation="vertical" style={{width: '100%', marginBottom: 12}} size="small">
        {canReadDirectory && <WorkbenchObjectLink to="/iam/users">返回用户目录</WorkbenchObjectLink>}
        <Space wrap style={{width: '100%', justifyContent: 'space-between'}}>
          <div>
            <Typography.Title level={4} style={{margin: 0}}>{member ? `${memberName(member)}的角色绑定` : '角色绑定'}</Typography.Title>
            <Typography.Text type="secondary">角色绑定提供激活资格，实际权限以当前已激活的角色为准。</Typography.Text>
          </div>
          <Space wrap>
            {member && canReadDirectory && <Button onClick={() => setShowMember(true)}>用户详情</Button>}
            <Button onClick={() => {void refresh()}}>刷新</Button>
            <ResourceGuard resourceKey={CREATE_PERMISSION}>
              <Button type="primary" disabled={!createAllowed || !usableVersion || inFlight || query.isError || query.isPending}
                onClick={() => {mutate.reset(); setEditorOpen(true)}}>新增角色绑定</Button>
            </ResourceGuard>
          </Space>
        </Space>
        {member && <Space wrap>
          {member.employeeNo && <Typography.Text code>{member.employeeNo}</Typography.Text>}
          {member.username && <Typography.Text type="secondary">@{member.username}</Typography.Text>}
          {member.companyName && <Typography.Text>{member.companyName}</Typography.Text>}
          <Tag color={member.status === 'ACTIVE' ? 'success' : 'default'}>{memberStatusName(member.status)}</Tag>
        </Space>}
        <Typography.Text type="secondary">显示时区 {zone}</Typography.Text>
    </Space>
    <WorkspaceList ariaLabel="角色绑定"
      filters={<Space wrap>
        <Input aria-label="搜索角色" placeholder="角色名称或编码" allowClear value={search}
          onChange={event => {setSearch(event.target.value); setPage(1)}} />
        <Select aria-label="所属应用" allowClear placeholder="全部应用" value={application} style={{minWidth: 150}}
          options={applications.map(([value, label]) => ({value, label}))}
          onChange={value => {setApplication(value); setPage(1)}} />
        <Select aria-label="绑定状态" allowClear placeholder="全部绑定状态" value={statusFilter} style={{minWidth: 150}}
          options={Object.entries(STATUS_NAMES).map(([value, label]) => ({value, label}))}
          onChange={value => {setStatusFilter(value); setPage(1)}} />
      </Space>}
      pageState={{
        loading: query.isPending, error: query.error, empty: matches.length === 0,
        emptyDescription: '没有符合条件的角色绑定', onRetry: () => {void query.refetch()},
      }}
      footer={<Space orientation="vertical" style={{width: '100%'}}>
        {targetUser.isError && (canCreate || canChange) && <Alert type="error" showIcon title="无法读取目标用户授权版本，请刷新后重试" />}
        {!targetUser.isError && (canCreate || canChange) && manageableUser.isFetched && !targetAllowed &&
          <Alert type="warning" showIcon title="当前委托范围未确认可以管理该成员" />}
        {member && canCreate && member.status !== 'ACTIVE' && <Alert type="info" showIcon title="启用成员后可新增角色绑定" />}
        {mutate.error && !editorOpen && !changeIntent && !unknown ? <Alert type="error" showIcon title="角色绑定操作未完成，请刷新后核对。" /> : null}
        {unknown && !editorOpen && !changeIntent &&
          <Recovery pending={mutate.isPending} canRetry={unknown.kind === 'create' ? createAllowed : changeAllowed}
            onRetry={retryUnknown} onResolve={() => {setUnknown(null); void refresh()}} />}
      </Space>}
      pagination={{mode: 'page', current, pageSize: PAGE_SIZE, total: matches.length, onChange: setPage}}
      table={<Table<AssignmentView> rowKey="assignmentId" dataSource={matches.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)}
        pagination={false} scroll={{x: 900}} columns={[
          {title: '角色', key: 'role', render: (_value, row) => <div>
            <Typography.Text strong>{row.roleName || row.roleCode || '角色资料暂不可用'}</Typography.Text>
            {row.roleName && row.roleCode && <div><Typography.Text type="secondary">{row.roleCode}</Typography.Text></div>}
          </div>},
          {title: '应用', key: 'application', render: (_value, row) => row.applicationName || row.applicationCode || '—'},
          {title: '绑定类型', dataIndex: 'assignmentType', render: value => TYPE_NAMES[value] || '历史绑定'},
          {title: '绑定状态', dataIndex: 'status', render: (value: string) => <Tag color={value === 'ACTIVE' ? 'success' : 'default'}>{STATUS_NAMES[value] || '未知'}</Tag>},
          {title: '绑定来源', key: 'source', render: (_value, row) => row.sourceDisplayName ||
            (row.sourceCategory === 'SYSTEM_PRESET' ? '系统预制' : '管理员授权绑定 · 授权人未知')},
          {title: '生效时间', dataIndex: 'validFrom', render: showTime},
          {title: '失效时间', dataIndex: 'validTo', render: showTime},
          {title: '操作', render: (_value, row) => {
            const disabled = !changeAllowed || !usableVersion || !safeVersion(row.version) || inFlight
            if (member?.status === 'ARCHIVED') return null
            return <ResourceGuard resourceKey={CHANGE_PERMISSION}>
              <Space>
                {row.status === 'ACTIVE' && <Button size="small" disabled={disabled} onClick={() => beginChange(row, 'suspend')}>暂停</Button>}
                {row.status === 'SUSPENDED' && <Button size="small" disabled={disabled} onClick={() => beginChange(row, 'resume')}>恢复</Button>}
                {!['REVOKED', 'EXPIRED'].includes(row.status) &&
                  <Button size="small" danger disabled={disabled} onClick={() => beginChange(row, 'revoke')}>撤销</Button>}
              </Space>
            </ResourceGuard>
          }},
        ]} />}
    />
    {editorOpen && safeVersion(userVersion) && <AssignmentEditor
      open saving={mutate.isPending}
      blocked={!createAllowed || !usableVersion || Boolean(unknown) || query.isError}
      error={mutate.error} expectedUserAuthVersion={userVersion} assignments={rows}
      roles={manageableRoles.data ?? []} rolesLoading={manageableRoles.isPending || manageableRoles.isFetching}
      rolesError={manageableRoles.error} onRetryRoles={() => {void manageableRoles.refetch()}}
      onCancel={() => setEditorOpen(false)}
      onSave={body => {
        if (createAllowed && usableVersion && body.expectedUserAuthVersion === userVersion
          && !manageableRoles.isError && !manageableRoles.isFetching
          && manageableRoles.data?.some(role => role.roleId === body.roleId)) start({kind: 'create', body})
      }}
      recovery={unknown && <Recovery pending={mutate.isPending} canRetry={createAllowed}
        onRetry={retryUnknown} onResolve={() => {setUnknown(null); setEditorOpen(false); void refresh()}} />}
    />}
    {changeIntent && <Modal open title={`${CHANGE_NAMES[changeIntent.operation]}角色绑定`}
      onCancel={() => setChangeIntent(null)} cancelText="取消" okText={`确认${CHANGE_NAMES[changeIntent.operation]}`}
      keyboard={!inFlight} closable={!inFlight} mask={{closable: false}}
      cancelButtonProps={{disabled: inFlight}}
      confirmLoading={mutate.isPending}
      okButtonProps={{disabled: inFlight || !changeAllowed || !usableVersion || Boolean(intentStale), danger: changeIntent.operation === 'revoke'}}
      onOk={() => {
        if (!reason.trim()) {setReasonError(true); return}
        if (!changeAllowed || !usableVersion || intentStale) return
        start({kind: 'change', assignmentId: changeIntent.row.assignmentId, operation: changeIntent.operation, body: {
          reason: reason.trim(), ticketNo: null, expectedAssignmentVersion: changeIntent.row.version, expectedUserAuthVersion: changeIntent.userVersion,
        }})
      }}>
      <Typography.Paragraph>{changeIntent.row.roleName || changeIntent.row.roleCode || '当前角色'}</Typography.Paragraph>
      <Form layout="vertical">
        <Form.Item label="变更原因" htmlFor="role-change-reason" required validateStatus={reasonError ? 'error' : undefined}
          help={reasonError ? '请输入变更原因' : undefined}>
          <Input.TextArea id="role-change-reason" rows={3} maxLength={300} autoFocus disabled={inFlight}
            value={reason} onChange={event => {setReason(event.target.value); setReasonError(false)}} />
        </Form.Item>
      </Form>
      {intentStale && !unknown && <Alert type="warning" showIcon title="绑定或成员资料已变化，请关闭后重新核对。" />}
      {mutate.error && !unknown ? <Alert type="error" showIcon title="未能保存角色绑定状态。" /> : null}
      {unknown && <Recovery pending={mutate.isPending} canRetry={changeAllowed}
        onRetry={retryUnknown} onResolve={() => {setUnknown(null); setChangeIntent(null); void refresh()}} />}
    </Modal>}
    {showMember && canReadDirectory && <MemberDetailDrawer open showRelations={false} member={member} loading={targetUser.isPending}
      error={targetUser.error} onClose={() => setShowMember(false)} afterClose={() => {}} onRetry={() => {void targetUser.refetch()}} />}
  </>
}

const Recovery = ({pending, canRetry, onRetry, onResolve}: {
  pending: boolean; canRetry: boolean; onRetry: () => void; onResolve: () => void
}) => <Alert type="warning" showIcon title="请求结果待核对"
  description={<Space wrap>
    <Button disabled={!canRetry || pending} onClick={onRetry}>重试原绑定请求</Button>
    <Button disabled={pending} onClick={onResolve}>已核对，结束等待</Button>
  </Space>} />
