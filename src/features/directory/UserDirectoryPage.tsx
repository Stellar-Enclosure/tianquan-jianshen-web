import {ApiError, WorkspaceList, useEmbeddedWorkbench, useWorkbenchLeaveGuard} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {permissionContextKey} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import {useRbac3Authorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Avatar, Button, Dropdown, Form, Input, Modal, Select, Space, Table, Tag, Typography} from 'antd'
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react'
import {useWritableFields} from '../../permissions/FieldCatalog'
import {ResourceGuard, useResourcePermission} from '../../permissions/ResourceGuard'
import {WorkbenchObjectLink} from '../../workbench/WorkbenchObjectLink'
import {useFeatureApi, useFeatureTenantContext} from '../shared/FeatureApi'
import {DirectoryPickers} from './DirectoryPickers'
import {directoryApi, type UserDirectoryFilter, type UserDirectoryView} from './directory.api'
import {EmployeeNoRuleDialog} from './EmployeeNoRuleDialog'
import {MemberDetailDrawer} from './MemberDetailDrawer'
import {isConflict, MemberEditor, type MemberEditorMode} from './MemberEditor'
import {
  emptyMemberFilter, memberDirectoryStateKey, memberName, memberRolesPath, memberRolesTitle, memberStatusName,
  memberStatuses, type MemberDirectoryState,
} from './memberDirectoryState'

export interface UserDirectoryPageProps {
  readonly initialUserId?: string
}

const CREATE = 'tianquan-jianshen.button.UserDirectoryPage.manage1.system.user.manage'
const MANAGE = 'tianquan-jianshen.button.UserDirectoryPage.manage2'
const STATUS = 'tianquan-jianshen.button.UserDirectoryPage.manage1.system.user-status.manage'
const ROLES = 'tianquan-jianshen.page.assignments'
const TABLE_WIDTH = 1155
const STATUS_LABELS = {ACTIVE: '启用成员', DISABLED: '停用成员', ARCHIVED: '归档成员'} as const
type NextStatus = keyof typeof STATUS_LABELS
type Action =
  | {kind: MemberEditorMode; member: UserDirectoryView | null}
  | {kind: 'rule'}
  | {kind: 'status'; member: UserDirectoryView; status: NextStatus}

export const UserDirectoryPage = ({initialUserId = ''}: UserDirectoryPageProps) => {
  const {status, binding} = useRbac3Authorization()
  const {effectiveTenantId} = useFeatureTenantContext()
  const context = status === 'READY' && binding ? permissionContextKey(binding) : null
  return <UserDirectory key={JSON.stringify([context, effectiveTenantId, initialUserId])}
    context={context} tenant={effectiveTenantId} initialUserId={initialUserId} />
}

const tableScrollable = (element: HTMLElement | null) => element?.querySelector<HTMLElement>('.ant-table-body, .ant-table-content')

function UserDirectory({initialUserId, context, tenant}: {
  readonly initialUserId: string
  readonly context: string | null
  readonly tenant: string | null
}) {
  const {activeTabKey} = useEmbeddedWorkbench()
  const api = directoryApi(useFeatureApi())
  const queryClient = useQueryClient()
  const stateKey = memberDirectoryStateKey(context, tenant)
  const scope = ['tianquan-jianshen', 'member-directory', context, tenant] as const
  const [initialView] = useState(() => queryClient.getQueryData<MemberDirectoryState>(stateKey))
  const restoreList = useRef(true)
  const root = useRef<HTMLDivElement>(null)
  const detailTrigger = useRef<HTMLElement | null>(null)
  const [draft, setDraft] = useState<UserDirectoryFilter>(initialView?.draft ?? emptyMemberFilter)
  const [submitted, setSubmitted] = useState<UserDirectoryFilter>(initialView?.submitted ?? emptyMemberFilter)
  const [detailId, setDetailId] = useState(initialUserId)
  const [action, setAction] = useState<Action | null>(null)
  const [pending, setPending] = useState(false)
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState(false)
  const [horizontalScroll, setHorizontalScroll] = useState(false)
  const canCreate = useResourcePermission(CREATE)
  const canManage = useResourcePermission(MANAGE)
  const canChangeStatus = useResourcePermission(STATUS)
  const statusWritable = useWritableFields('UserStatusCommandDTO')
  const listMode = !initialUserId
  const ready = context !== null && tenant !== null
  const userKey = (id: string) => ['tianquan-jianshen', 'directory-user', context, tenant, id] as const
  const usersKey = ['tianquan-jianshen', 'directory-users', context, tenant] as const
  const users = useQuery({
    queryKey: [...usersKey, submitted], queryFn: ({signal}) => api.users(submitted, signal),
    enabled: ready && listMode,
  })
  const detail = useQuery({
    queryKey: userKey(detailId), queryFn: ({signal}) => api.user(detailId, signal),
    enabled: ready && detailId !== '',
  })
  const options = useQuery({
    queryKey: [...scope, 'personnel-options'], queryFn: ({signal}) => api.personnelOptions(signal),
    enabled: ready, staleTime: 30_000,
  })
  useEffect(() => {
    queryClient.setQueryDefaults(['tianquan-jianshen', 'member-directory-ui'], {gcTime: Infinity})
  }, [queryClient])
  useEffect(() => {
    const scrollArea = tableScrollable(root.current)
    if (!scrollArea || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => {
      const overflowing = scrollArea.scrollWidth > scrollArea.clientWidth
      setHorizontalScroll(overflowing)
      if (overflowing) {
        scrollArea.tabIndex = 0
        scrollArea.setAttribute('aria-label', '横向滚动查看更多成员字段')
        scrollArea.setAttribute('role', 'region')
      } else {
        scrollArea.removeAttribute('tabindex')
        scrollArea.removeAttribute('aria-label')
        scrollArea.removeAttribute('role')
      }
    })
    observer.observe(scrollArea)
    return () => observer.disconnect()
  }, [users.data])
  const refreshMember = (id?: string) => {
    void queryClient.invalidateQueries({queryKey: usersKey})
    if (id) void queryClient.invalidateQueries({queryKey: userKey(id)})
  }
  const statusChange = useMutation({
    mutationFn: ({member, status, input}: {member: UserDirectoryView; status: NextStatus; input: string}) =>
      api.changeUserStatus(member.userId, {status, reason: input, expectedAuthVersion: member.authVersion}),
    onSuccess: (updated, attempt) => {
      if (updated) queryClient.setQueryData(userKey(attempt.member.userId), updated)
      setAction(null)
      refreshMember(attempt.member.userId)
    },
    onError: (error, attempt) => {
      if (isConflict(error) || !(error instanceof ApiError) || error.retryable) refreshMember(attempt.member.userId)
    },
  })
  const childPending = useCallback((busy: boolean) => setPending(busy), [])
  useWorkbenchLeaveGuard(activeTabKey, {
    dirty: action !== null,
    pendingMutation: pending || statusChange.isPending,
  })

  const updateView = (nextDraft: UserDirectoryFilter, nextSubmitted: UserDirectoryFilter) => {
    setDraft(nextDraft)
    setSubmitted(nextSubmitted)
    if (ready) queryClient.setQueryData<MemberDirectoryState>(stateKey, previous => ({
      ...previous, draft: nextDraft, submitted: nextSubmitted,
    }))
  }

  const rememberViewport = (focus?: string) => {
    if (!ready || !listMode) return
    queryClient.setQueryData<MemberDirectoryState>(stateKey, previous => ({
      draft, submitted, focus: focus ?? previous?.focus,
      pageScroll: window.scrollY,
      tableScroll: tableScrollable(root.current)?.scrollLeft,
    }))
  }
  useLayoutEffect(() => {
    if (!listMode || !restoreList.current || !users.isSuccess) return
    restoreList.current = false
    const prior = initialView
    if (!prior || (prior.focus === undefined && prior.tableScroll === undefined && prior.pageScroll === undefined)) return
    const target = [...(root.current?.querySelectorAll<HTMLElement>('[data-member-focus]') ?? [])]
      .find(element => element.dataset.memberFocus === prior.focus)
    const scrollable = tableScrollable(root.current)
    if (scrollable && prior.tableScroll !== undefined) scrollable.scrollLeft = prior.tableScroll
    if (prior.pageScroll && prior.pageScroll !== window.scrollY) window.scrollTo(0, prior.pageScroll)
    const trigger = target?.matches('a, button, input') ? target : target?.querySelector<HTMLElement>('a, button, input')
    trigger?.focus({preventScroll: true})
  }, [initialView, listMode, users.isSuccess])

  const openDetail = (member: UserDirectoryView, trigger: HTMLElement) => {
    detailTrigger.current = trigger
    rememberViewport(trigger.dataset.memberFocus)
    queryClient.setQueryData(userKey(member.userId), (previous: UserDirectoryView | undefined) => previous ?? member)
    setDetailId(member.userId)
    void queryClient.invalidateQueries({queryKey: userKey(member.userId), refetchType: 'none'})
  }
  const closeDetail = () => {
    setDetailId('')
  }
  const openStatus = (member: UserDirectoryView, status: NextStatus) => {
    statusChange.reset()
    setReason('')
    setReasonError(false)
    setAction({kind: 'status', member, status})
  }
  const managedActions = (member: UserDirectoryView) => !ready || member.status === 'ARCHIVED' ? [] : [
    ...(canManage ? [
      {key: 'profile', label: '编辑成员资料', onClick: () => setAction({kind: 'profile', member})},
      {key: 'login', label: '更换登录账号', onClick: () => setAction({kind: 'login', member})},
    ] : []),
    ...(canChangeStatus && statusWritable ? [
      {key: 'status', label: member.status === 'ACTIVE' ? '停用成员' : '启用成员',
        onClick: () => openStatus(member, member.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE')},
      {key: 'archive', label: '归档成员', danger: true, onClick: () => openStatus(member, 'ARCHIVED')},
    ] : []),
  ]

  const shown = detail.data?.userId === detailId ? detail.data : undefined
  const detailButtons = shown && !detail.isError && !detail.isFetching
    ? managedActions(shown).map(command => <Button key={command.key} danger={command.danger} onClick={command.onClick}>{command.label}</Button>)
    : undefined
  const submitFilters = () => {
    updateView(draft, {...draft, query: draft.query?.trim() || undefined, page: 0, size: submitted.size})
  }

  return <div
    ref={root}
    style={{minWidth: 0}}
    onFocusCapture={event => {
      const target = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>('[data-member-focus]') : null
      if (target?.dataset.memberFocus) rememberViewport(target.dataset.memberFocus)
    }}
    onScrollCapture={() => rememberViewport()}
  >
    {listMode && <>
      <Space wrap style={{width: '100%', justifyContent: 'space-between', marginBottom: 12}}>
        <Typography.Title level={4} style={{margin: 0}}>用户目录</Typography.Title>
        <Space wrap>
          <ResourceGuard resourceKey={CREATE}>
            <Button disabled={!ready} onClick={() => setAction({kind: 'rule'})}>工号规则</Button>
            <Button type="primary" disabled={!ready} data-member-focus="create" onClick={event => {
              detailTrigger.current = event.currentTarget
              setAction({kind: 'create', member: null})
            }}>新增成员</Button>
          </ResourceGuard>
        </Space>
      </Space>
      <WorkspaceList
      ariaLabel="租户成员"
      toolbar={<Space wrap style={{width: '100%', justifyContent: 'space-between'}}>
        <Space wrap>
          <Typography.Text strong>租户成员</Typography.Text>
          {users.data && <Tag>{users.data.total} 位</Tag>}
          {horizontalScroll && <Typography.Text type="secondary">横向滚动查看全部字段</Typography.Text>}
        </Space>
        <Button disabled={!ready || users.isFetching} onClick={() => {void users.refetch()}}>刷新</Button>
      </Space>}
      filters={
        <Form layout="vertical" onFinish={submitFilters}>
          <div style={{display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 150px), 1fr))', gap: 12, alignItems: 'start'}}>
            <Form.Item label="关键词" htmlFor="member-keyword">
              <Input id="member-keyword" aria-label="关键词" placeholder="姓名 / 用户名 / 手机号 / 工号" allowClear
                value={draft.query ?? ''} onChange={event => updateView({...draft, query: event.target.value}, submitted)} />
            </Form.Item>
            <DirectoryPickers options={options.data} mode="filter" value={draft} disabled={!ready || options.isError || !options.data}
              onChange={selection => updateView({...draft, companyId: selection.companyId, departmentId: selection.departmentId, positionId: selection.positionId}, submitted)} />
            <Form.Item label="成员状态">
              <Select aria-label="成员状态" allowClear placeholder="全部状态" options={memberStatuses} value={draft.status}
                onChange={status => updateView({...draft, status}, submitted)} />
            </Form.Item>
            <Form.Item label=" " colon={false}>
              <Space>
                <Button type="primary" htmlType="submit" disabled={!ready}>查询</Button>
                <Button onClick={() => updateView({...emptyMemberFilter, size: submitted.size}, {...emptyMemberFilter, size: submitted.size})}>重置</Button>
              </Space>
            </Form.Item>
          </div>
          {options.isError && <Alert type="warning" showIcon title="公司、部门和岗位暂时无法读取"
            action={<Button onClick={() => {void options.refetch()}}>重试</Button>} />}
        </Form>
      }
      pageState={{
        loading: users.isPending, error: users.error, empty: users.isSuccess && users.data.items.length === 0,
        emptyDescription: '没有找到符合条件的成员', onRetry: () => {void users.refetch()},
      }}
      table={<Table<UserDirectoryView>
        rowKey="userId" size="small" dataSource={users.data?.items ?? []} scroll={{x: TABLE_WIDTH}} pagination={false}
        columns={[
          {title: '用户', key: 'user', width: 152, render: (_value, member) => <Space align="center">
            <Avatar src={member.avatarUrl} aria-hidden="true">{memberName(member).slice(0, 1)}</Avatar>
            <div>
              <Button type="link" style={{height: 'auto', padding: 0}} data-member-focus={`name:${member.userId}`}
                onClick={event => openDetail(member, event.currentTarget)}>{memberName(member)}</Button>
              <div><Typography.Text type="secondary">{member.username ? `@${member.username}` : '账号资料暂不可用'}</Typography.Text></div>
            </div>
          </Space>},
          {title: '工号', dataIndex: 'employeeNo', width: 145,
            render: value => <Typography.Text code style={{whiteSpace: 'nowrap'}}>{value || '—'}</Typography.Text>},
          {title: '手机号', dataIndex: 'mobile', width: 131, render: value => <span style={{whiteSpace: 'nowrap'}}>{value || '—'}</span>},
          {title: '所属公司', dataIndex: 'companyName', width: 108, ellipsis: true, render: value => value || '—'},
          {title: '所属部门', key: 'department', width: 150, ellipsis: true,
            render: (_value, member) => member.departmentPath || member.departmentName || '—'},
          {title: '岗位', dataIndex: 'positionName', width: 106, ellipsis: true, render: value => value || '—'},
          {title: '角色绑定', dataIndex: 'roleBindingCount', width: 100, render: (value, member) => {
            if (typeof value !== 'number') return '—'
            if (value === 0) return <Typography.Text type="secondary">暂无有效绑定</Typography.Text>
            return <ResourceGuard resourceKey={ROLES} fallback={`${value} 项`}>
              <span data-member-focus={`count:${member.userId}`}>
                <WorkbenchObjectLink to={memberRolesPath(member.userId)} tabTitle={memberRolesTitle(member)}
                  onActivate={() => rememberViewport(`count:${member.userId}`)}>{value} 项</WorkbenchObjectLink>
              </span>
            </ResourceGuard>
          }},
          {title: '成员状态', dataIndex: 'status', width: 90, render: value => <Tag color={value === 'ACTIVE' ? 'success' : 'default'}>{memberStatusName(value)}</Tag>},
          {title: '操作', key: 'actions', fixed: 'right', width: 172, render: (_value, member) => {
            const commands = managedActions(member)
            return <Space size="small" style={{whiteSpace: 'nowrap'}}>
              <Button size="small" type="link" style={{padding: 0}} data-member-focus={`detail:${member.userId}`}
                onClick={event => openDetail(member, event.currentTarget)}>详情</Button>
              <ResourceGuard resourceKey={ROLES}>
                <span data-member-focus={`role:${member.userId}`}>
                  <WorkbenchObjectLink to={memberRolesPath(member.userId)} tabTitle={memberRolesTitle(member)}
                    onActivate={() => rememberViewport(`role:${member.userId}`)}>角色绑定</WorkbenchObjectLink>
                </span>
              </ResourceGuard>
              {commands.length > 0 && <Dropdown trigger={['click']} menu={{items: commands}}>
                <Button size="small" type="text" aria-label={`${memberName(member)}的更多操作`}>更多</Button>
              </Dropdown>}
            </Space>
          }},
        ]}
      />}
      pagination={{
        mode: 'page', current: (users.data?.page ?? submitted.page ?? 0) + 1,
        pageSize: users.data?.size ?? submitted.size ?? 20, total: users.data?.total ?? 0, showSizeChanger: true,
        onChange: (page, size) => updateView(draft, {...submitted, page: size === submitted.size ? page - 1 : 0, size}),
      }}
      />
    </>}
    <MemberDetailDrawer
      open={detailId !== ''} member={shown} loading={detail.isPending} error={detail.error} options={options.data}
      onClose={closeDetail} onRetry={() => {void detail.refetch()}} actions={detailButtons}
      afterClose={() => {
        const trigger = detailTrigger.current
        if (trigger?.isConnected) trigger.focus({preventScroll: true})
      }} onOpenRoles={() => {
        const trigger = detailTrigger.current
        rememberViewport(trigger?.dataset.memberFocus)
        setDetailId('')
      }}
    />
    {action && (action.kind === 'create' || action.kind === 'profile' || action.kind === 'login') && <MemberEditor
      key={`${action.kind}:${action.member?.userId ?? ''}`} mode={action.kind} member={action.member} api={api} scope={scope}
      options={options.data} optionsError={options.isError || options.isFetching}
      canWrite={ready && (action.kind === 'create' ? canCreate : canManage)}
      onPending={childPending} onRetryOptions={() => {void options.refetch()}} onClose={() => setAction(null)}
      onConflict={() => refreshMember(action.member?.userId)}
      onSuccess={(updated, mode) => {
        setAction(null)
        queryClient.setQueryData(userKey(updated.userId), updated)
        setDetailId(updated.userId)
        refreshMember(updated.userId)
        if (mode === 'create') void queryClient.invalidateQueries({queryKey: [...scope, 'employee-number-rule']})
      }}
    />}
    {action?.kind === 'rule' && <EmployeeNoRuleDialog api={api} scope={scope} canWrite={ready && canCreate}
      onClose={() => setAction(null)} onPending={childPending} />}
    {action?.kind === 'status' && <Modal
      open title={STATUS_LABELS[action.status]} onCancel={() => setAction(null)} cancelText="取消" okText="确认"
      keyboard={!statusChange.isPending} closable={!statusChange.isPending} mask={{closable: false}}
      cancelButtonProps={{disabled: statusChange.isPending}} confirmLoading={statusChange.isPending}
      okButtonProps={{danger: action.status !== 'ACTIVE', disabled: !canChangeStatus || !statusWritable || statusChange.isError}}
      onOk={() => {
        if (!reason.trim()) {setReasonError(true); return}
        if (canChangeStatus && statusWritable) statusChange.mutate({member: action.member, status: action.status, input: reason.trim()})
      }}
    >
      <Typography.Paragraph>{memberName(action.member)}{action.member.employeeNo ? ` · ${action.member.employeeNo}` : ''}</Typography.Paragraph>
      {action.status === 'ARCHIVED' && <Alert type="warning" showIcon title="归档后仅可查看该成员的历史资料。" />}
      <Form layout="vertical">
        <Form.Item label="变更原因" htmlFor="member-status-reason" required
          validateStatus={reasonError ? 'error' : undefined} help={reasonError ? '请输入变更原因' : undefined}>
          <Input.TextArea id="member-status-reason" rows={3} maxLength={300} showCount autoFocus value={reason}
            disabled={statusChange.isPending} onChange={event => {setReason(event.target.value); setReasonError(false)}} />
        </Form.Item>
      </Form>
      {statusChange.isError && <Alert type="error" showIcon title="未能确认变更结果。请关闭后重新核对成员状态。" />}
    </Modal>}
  </div>
}
