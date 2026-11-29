import {useWritableFields} from '../../permissions/FieldCatalog'
import {ResourceGuard, useResourcePermission} from '../../permissions/ResourceGuard'
import {useRbac3Authorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Button, Card, Checkbox, Form, Input, Popconfirm, Select, Space, Table, Tabs, Tag} from 'antd'
import {useMemo, type ReactNode} from 'react'
import {personnelDirectory, pickerSearch} from './DirectoryPickers'
import {memberStatusName} from './memberDirectoryState'
import {usePermission} from '@stellar-enclosure/stellar-enclosure-web-shared/react-permissions'
import {PageState} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {useFeatureApi, useFeatureTenantContext} from '../shared/FeatureApi'
import {
  directoryApi,
  type PersonnelOptions,
  type OrganizationAssignmentCommand,
  type PositionAssignmentCommand,
  type UserOrganizationAssignmentView,
  type UserPositionAssignmentView,
} from './directory.api'

export interface UserRelationsPanelProps {
  readonly userId: string
  readonly authVersion: number
  readonly options?: PersonnelOptions
  readonly readOnly?: boolean
}

interface OrganizationFormValues {
  readonly orgUnitId: string
  readonly validFrom: string
  readonly validTo?: string
  readonly reason?: string
  readonly ticketNo?: string
}

interface PositionFormValues extends OrganizationFormValues {
  readonly positionId: string
  readonly primaryAssignment?: boolean
}

export const UserRelationsPanel = ({userId, options, readOnly = false}: UserRelationsPanelProps) => {
  const {status, snapshot, binding} = useRbac3Authorization()
  const permission = usePermission(status === 'READY' ? snapshot : null, binding)
  const readOrganization = permission.allows({mode: 'ALL', codes: ['system:user-organization:read']})
  const readPosition = permission.allows({mode: 'ALL', codes: ['system:user-position:read']})
  const canManageOrganization = useResourcePermission('tianquan-jianshen.button.UserRelationsPanel.manage1.system.user-organization.manage')
  const canManagePosition = useResourcePermission('tianquan-jianshen.button.UserRelationsPanel.manage1.system.user-position.manage')
  const {effectiveTenantId} = useFeatureTenantContext()
  const api = directoryApi(useFeatureApi())
  const queryClient = useQueryClient()
  const normalizedUserId = userId.trim()
  const tenant = effectiveTenantId ?? 'none'
  const organizationKey = ['tianquan-jianshen', 'user-organization-assignments', tenant, normalizedUserId]
  const positionKey = ['tianquan-jianshen', 'user-position-assignments', tenant, normalizedUserId]
  const [organizationForm] = Form.useForm<OrganizationFormValues>()
  const [positionForm] = Form.useForm<PositionFormValues>()
  const positionOrganization = Form.useWatch('orgUnitId', positionForm)
  const directory = useMemo(() => personnelDirectory(options), [options])
  const organizationName = (id: string) => directory.organizations.get(id)?.path || directory.organizations.get(id)?.name || '组织资料暂不可用'
  const relatedPositionChoices = directory.positionChoices({departmentId: positionOrganization}, true)

  const organizations = useQuery({
    queryKey: organizationKey,
    queryFn: () => api.organizationAssignments(normalizedUserId),
    enabled: readOrganization && normalizedUserId.length > 0,
  })
  const positions = useQuery({
    queryKey: positionKey,
    queryFn: () => api.positionAssignments(normalizedUserId),
    enabled: readPosition && normalizedUserId.length > 0,
  })
  const orgFields = useWritableFields('UserOrganizationAssignmentService$AssignCommand')
  const orgWritable = Boolean(options) && canManageOrganization && orgFields && !readOnly
  const positionFields = useWritableFields('UserPositionAssignmentService$AssignCommand')
  const positionWritable = Boolean(options) && canManagePosition && positionFields && !readOnly
  const assignOrganization = useMutation({
    mutationFn: (values: OrganizationFormValues) => {
      const command: OrganizationAssignmentCommand = {
        orgUnitId: values.orgUnitId,
        validFrom: values.validFrom,
        validTo: values.validTo || null,
        reason: values.reason ?? '',
        ticketNo: values.ticketNo ?? '',
      }
      return api.assignOrganization(normalizedUserId, command)
    },
    onSuccess: async () => {
      organizationForm.resetFields()
      await queryClient.invalidateQueries({queryKey: organizationKey})
    },
  })
  const revokeOrganization = useMutation({
    mutationFn: (assignment: UserOrganizationAssignmentView) => api.revokeOrganization(
      normalizedUserId,
      assignment.assignmentId,
      assignment.version,
    ),
    onSuccess: async () => queryClient.invalidateQueries({queryKey: organizationKey}),
  })
  const assignPosition = useMutation({
    mutationFn: (values: PositionFormValues) => {
      const command: PositionAssignmentCommand = {
        orgUnitId: values.orgUnitId,
        positionId: values.positionId,
        primaryAssignment: values.primaryAssignment ?? false,
        validFrom: values.validFrom,
        validTo: values.validTo || null,
        reason: values.reason ?? '',
        ticketNo: values.ticketNo ?? '',
      }
      return api.assignPosition(normalizedUserId, command)
    },
    onSuccess: async () => {
      positionForm.resetFields()
      await queryClient.invalidateQueries({queryKey: positionKey})
    },
  })
  const revokePosition = useMutation({
    mutationFn: (assignment: UserPositionAssignmentView) => api.revokePosition(
      normalizedUserId,
      assignment.assignmentId,
      assignment.version,
    ),
    onSuccess: async () => queryClient.invalidateQueries({queryKey: positionKey}),
  })

  const organizationError = assignOrganization.error ?? revokeOrganization.error
  const positionError = assignPosition.error ?? revokePosition.error

  if (!readOrganization && !readPosition && (readOnly || (!canManageOrganization && !canManagePosition))) return null

  return (
    <Card
      title="成员关系"
    >
      <Tabs
        animated={false}
        items={[
          ...(readOrganization || (!readOnly && canManageOrganization) ? [{
            key: 'organizations',
            label: '组织关系',
            children: (
              <RelationSection
                error={organizationError}
                form={!readOnly && canManageOrganization && (
                  <Form
                    form={organizationForm}
                    layout="vertical"
                    disabled={!orgWritable}
                    onFinish={(values) => orgWritable && assignOrganization.mutate(values)}
                    initialValues={{validTo: ''}}
                  >
                    <Space wrap align="start">
                      <Form.Item name="orgUnitId" label="公司或部门" rules={[{required: true}]}>
                        <Select options={directory.organizationChoices} showSearch={{filterOption: pickerSearch}}
                          placeholder="按公司或部门路径搜索" style={{minWidth: 200}} />
                      </Form.Item>
                      <Form.Item name="validFrom" label="生效时间" rules={[{required: true, whitespace: true}]}>
                        <Input placeholder="2026-08-29T00:00:00Z" />
                      </Form.Item>
                      <Form.Item name="validTo" label="失效时间">
                        <Input placeholder="留空表示长期有效" />
                      </Form.Item>
                      <Form.Item name="reason" label="原因">
                        <Input />
                      </Form.Item>
                      <Form.Item name="ticketNo" label="外部工单号">
                        <Input />
                      </Form.Item>
                    </Space>
                    <ResourceGuard resourceKey="tianquan-jianshen.button.UserRelationsPanel.manage1.system.user-organization.manage">
                      <Button type="primary" htmlType="submit" loading={assignOrganization.isPending}>
                        保存组织关系
                      </Button>
                    </ResourceGuard>
                  </Form>
                )}
                query={readOrganization ? organizations : {...organizations, isPending: false}}
                emptyDescription={readOrganization ? '该成员暂无组织关系' : '当前账号无权查看历史组织关系'}
              >
                <Table<UserOrganizationAssignmentView>
                  rowKey="assignmentId"
                  dataSource={organizations.data ?? []}
                  pagination={false}
                  scroll={{x: 'max-content'}}
                  columns={[
                    {title: '所属组织', dataIndex: 'orgUnitId', render: organizationName},
                    {title: '状态', dataIndex: 'status', render: (value: string) => <Tag>{memberStatusName(value)}</Tag>},
                    {title: '来源', dataIndex: 'sourceType'},
                    {
                      title: '操作',
                      render: (_value: unknown, assignment: UserOrganizationAssignmentView) => !readOnly && (
                        <OrganizationRevokeAction
                          assignment={assignment}
                          loading={revokeOrganization.isPending && revokeOrganization.variables?.assignmentId === assignment.assignmentId}
                          onRevoke={() => revokeOrganization.mutate(assignment)}
                        />
                      ),
                    },
                  ]}
                />
              </RelationSection>
            ),
          }] : []),
          ...(readPosition || (!readOnly && canManagePosition) ? [{
            key: 'positions',
            label: '岗位任职',
            children: (
              <RelationSection
                error={positionError}
                form={!readOnly && canManagePosition && (
                  <Form
                    form={positionForm}
                    layout="vertical"
                    disabled={!positionWritable}
                    onFinish={(values) => positionWritable && assignPosition.mutate(values)}
                    initialValues={{primaryAssignment: false, validTo: ''}}
                  >
                    <Space wrap align="start">
                      <Form.Item name="orgUnitId" label="岗位所属公司或部门" rules={[{required: true}]}>
                        <Select options={directory.organizationChoices} showSearch={{filterOption: pickerSearch}}
                          onChange={() => positionForm.setFieldValue('positionId', undefined)}
                          placeholder="按组织路径搜索" style={{minWidth: 200}} />
                      </Form.Item>
                      <Form.Item name="positionId" label="岗位" rules={[{required: true}]}>
                        <Select options={relatedPositionChoices} disabled={!positionOrganization}
                          showSearch={{filterOption: pickerSearch}} placeholder="搜索岗位" style={{minWidth: 160}} />
                      </Form.Item>
                      <Form.Item name="validFrom" label="生效时间" rules={[{required: true, whitespace: true}]}>
                        <Input placeholder="2026-08-29T00:00:00Z" />
                      </Form.Item>
                      <Form.Item name="validTo" label="失效时间">
                        <Input placeholder="留空表示长期有效" />
                      </Form.Item>
                      <Form.Item name="reason" label="原因">
                        <Input />
                      </Form.Item>
                      <Form.Item name="ticketNo" label="外部工单号">
                        <Input />
                      </Form.Item>
                      <Form.Item name="primaryAssignment" valuePropName="checked" label="主岗位">
                        <Checkbox>设为主岗位</Checkbox>
                      </Form.Item>
                    </Space>
                    <ResourceGuard resourceKey="tianquan-jianshen.button.UserRelationsPanel.manage1.system.user-position.manage">
                      <Button type="primary" htmlType="submit" loading={assignPosition.isPending}>
                        保存岗位任职
                      </Button>
                    </ResourceGuard>
                  </Form>
                )}
                query={readPosition ? positions : {...positions, isPending: false}}
                emptyDescription={readPosition ? '该成员暂无岗位任职' : '当前账号无权查看历史岗位任职'}
              >
                <Table<UserPositionAssignmentView>
                  rowKey="assignmentId"
                  dataSource={positions.data ?? []}
                  pagination={false}
                  scroll={{x: 'max-content'}}
                  columns={[
                    {title: '岗位', dataIndex: 'positionId', render: (id: string) => directory.positions.get(id)?.name || '岗位资料暂不可用'},
                    {title: '所属组织', dataIndex: 'orgUnitId', render: organizationName},
                    {title: '主岗位', dataIndex: 'primaryAssignment', render: (value: boolean) => value ? '是' : '否'},
                    {title: '状态', dataIndex: 'status', render: (value: string) => <Tag>{memberStatusName(value)}</Tag>},
                    {title: '来源', dataIndex: 'sourceType'},
                    {
                      title: '操作',
                      render: (_value: unknown, assignment: UserPositionAssignmentView) => !readOnly && (
                        <PositionRevokeAction
                          assignment={assignment}
                          loading={revokePosition.isPending && revokePosition.variables?.assignmentId === assignment.assignmentId}
                          onRevoke={() => revokePosition.mutate(assignment)}
                        />
                      ),
                    },
                  ]}
                />
              </RelationSection>
            ),
          }] : []),
        ]}
      />
    </Card>
  )
}

interface RelationSectionProps {
  readonly error: unknown
  readonly form: ReactNode
  readonly query: {
    readonly isPending: boolean
    readonly error: unknown
    readonly data?: readonly unknown[]
    readonly refetch: () => unknown
  }
  readonly emptyDescription: string
  readonly children: ReactNode
}

const RelationSection = ({error, form, query, emptyDescription, children}: RelationSectionProps) => (
  <Space orientation="vertical" size="middle" style={{width: '100%'}}>
    {form}
    {error ? (
      <Alert
        type="error"
        showIcon
        title={error instanceof Error ? error.message : String(error)}
        action={<Button size="small" onClick={() => {void query.refetch()}}>刷新</Button>}
      />
    ) : null}
    <PageState
      loading={query.isPending}
      error={query.error}
      empty={query.data?.length === 0}
      emptyDescription={emptyDescription}
      onRetry={() => { void query.refetch() }}
      showPartial
    >
      {children}
    </PageState>
  </Space>
)

interface OrganizationRevokeActionProps {
  readonly assignment: UserOrganizationAssignmentView
  readonly loading: boolean
  readonly onRevoke: () => void
}

const OrganizationRevokeAction = ({assignment, loading, onRevoke}: OrganizationRevokeActionProps) => {
  if (assignment.sourceType !== 'MANUAL' || !['ACTIVE', 'SUSPENDED'].includes(assignment.status)) {
    return <Tag>只读</Tag>
  }
  return (
    <ResourceGuard resourceKey="tianquan-jianshen.button.UserRelationsPanel.manage2.system.user-organization.manage">
      <Popconfirm title="确认撤销组织关系？" okText="确认撤销组织关系" cancelText="取消" onConfirm={onRevoke}>
        <Button size="small" danger loading={loading}>撤销组织关系</Button>
      </Popconfirm>
    </ResourceGuard>
  )
}

interface PositionRevokeActionProps {
  readonly assignment: UserPositionAssignmentView
  readonly loading: boolean
  readonly onRevoke: () => void
}

const PositionRevokeAction = ({assignment, loading, onRevoke}: PositionRevokeActionProps) => {
  if (assignment.sourceType !== 'MANUAL' || !['ACTIVE', 'SUSPENDED'].includes(assignment.status)) {
    return <Tag>只读</Tag>
  }
  return (
    <ResourceGuard resourceKey="tianquan-jianshen.button.UserRelationsPanel.manage2.system.user-position.manage">
      <Popconfirm title="确认撤销岗位关系？" okText="确认撤销岗位关系" cancelText="取消" onConfirm={onRevoke}>
        <Button size="small" danger loading={loading}>撤销岗位关系</Button>
      </Popconfirm>
    </ResourceGuard>
  )
}
