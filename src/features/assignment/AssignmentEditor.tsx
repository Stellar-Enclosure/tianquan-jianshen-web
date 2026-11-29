import type {ReactNode} from 'react'
import {Alert, Button, Form, Input, Modal, Select, Space, Typography} from 'antd'
import {useState} from 'react'
import {useWritableFields} from '../../permissions/FieldCatalog'
import type {ManageableRoleView} from '../management-policy/managementPolicy.api'
import {canonicalUtcInstant, utcInstantNanos} from '../shared/utcInstants'
import type {AssignmentView, CreateAssignmentCommand} from './assignment.api'

interface AssignmentForm {
  readonly roleId: string
  readonly validFrom: string
  readonly validTo?: string
  readonly assignmentType: CreateAssignmentCommand['assignmentType']
  readonly reason: string
  readonly ticketNo?: string
}

export interface AssignmentEditorProps {
  readonly open: boolean
  readonly saving: boolean
  readonly blocked: boolean
  readonly expectedUserAuthVersion: number
  readonly assignments: readonly AssignmentView[]
  readonly roles: readonly ManageableRoleView[]
  readonly rolesLoading: boolean
  readonly rolesError?: unknown
  readonly error?: unknown
  readonly recovery?: ReactNode
  readonly onRetryRoles: () => void
  readonly onCancel: () => void
  readonly onSave: (command: CreateAssignmentCommand) => void
}

const blocksOverlap = new Set(['PENDING', 'ACTIVE', 'SUSPENDED'])
const overlaps = (assignments: readonly AssignmentView[], roleId: string, from: string, to: string | null) =>
  assignments.some(assignment => {
    if (assignment.roleId !== roleId || !blocksOverlap.has(assignment.status)) return false
    const existingFrom = canonicalUtcInstant(assignment.validFrom)
    const existingTo = assignment.validTo === null ? null : canonicalUtcInstant(assignment.validTo)
    if (!existingFrom || existingTo === undefined) return true
    return (!to || utcInstantNanos(existingFrom) < utcInstantNanos(to))
      && (!existingTo || utcInstantNanos(existingTo) > utcInstantNanos(from))
  })

const rolesInScope = (roles: readonly ManageableRoleView[], application: string | undefined, search: string) => {
  const keyword = search.trim().toLocaleLowerCase()
  return roles.filter(role => (!application || role.applicationCode === application)
    && [role.roleName, role.roleCode].some(label => label.toLocaleLowerCase().includes(keyword)))
}

export const AssignmentEditor = ({
  open, saving, blocked, error, expectedUserAuthVersion, assignments, roles, rolesLoading, rolesError, recovery,
  onRetryRoles, onCancel, onSave,
}: AssignmentEditorProps) => {
  const fieldsWritable = useWritableFields('AssignRequestDTO')
  const [form] = Form.useForm<AssignmentForm>()
  const [application, setApplication] = useState<string>()
  const [search, setSearch] = useState('')
  const disabled = !fieldsWritable || blocked || saving
  const availableRoles = rolesInScope(roles, application, search)
  const applications = [...new Map(roles.flatMap(role => role.applicationCode
    ? [[role.applicationCode, role.applicationName || role.applicationCode] as const] : [])).entries()]
  const handleSubmit = (values: AssignmentForm) => {
    if (disabled || rolesLoading || rolesError || !availableRoles.some(role => role.roleId === values.roleId)) return
    if (values.assignmentType !== 'DIRECT' && values.assignmentType !== 'TEMPORARY') return
    const from = canonicalUtcInstant(values.validFrom)
    const to = values.validTo?.trim() ? canonicalUtcInstant(values.validTo) : null
    if (!from || to === undefined || (to !== null && utcInstantNanos(to) <= utcInstantNanos(from))) return
    if (overlaps(assignments, values.roleId, from, to)) {
      form.setFields([{name: 'validFrom', errors: ['同一角色已有重叠的绑定时段']}])
      return
    }
    onSave({
      roleId: values.roleId, validFrom: from, validTo: to, assignmentType: values.assignmentType,
      reason: values.reason.trim(), ticketNo: values.ticketNo?.trim() || null, expectedUserAuthVersion,
    })
  }
  return (
    <Modal title="新增角色绑定" open={open} footer={null}
      closable={!saving && !recovery} keyboard={!saving && !recovery} mask={{closable: false}} onCancel={onCancel} destroyOnHidden>
      {error && !recovery ? <Alert type="error" showIcon title="未能保存角色绑定，请核对资料后重试。" /> : null}
      {recovery}
      {rolesError ? <Alert type="error" showIcon title="可管理角色读取失败"
        action={<Button onClick={onRetryRoles}>重试</Button>} /> : null}
      <Form<AssignmentForm> disabled={disabled} form={form} preserve={false} layout="vertical"
        initialValues={{assignmentType: 'DIRECT'}} onFinish={handleSubmit}>
        <Form.Item label="所属应用">
          <Select aria-label="所属应用" value={application} allowClear placeholder="全部可管理应用"
            options={applications.map(([value, label]) => ({value, label}))}
            disabled={rolesLoading || Boolean(rolesError)}
            onChange={value => {setApplication(value); form.setFieldValue('roleId', undefined)}} />
        </Form.Item>
        <Form.Item label="查找可管理角色" htmlFor="assign-role-search">
          <Input id="assign-role-search" placeholder="角色名称或编码" value={search} allowClear onChange={event => {
            const value = event.target.value
            setSearch(value)
            const selected = form.getFieldValue('roleId')
            if (selected && !rolesInScope(roles, application, value).some(role => role.roleId === selected)) {
              form.setFieldValue('roleId', undefined)
            }
          }} />
        </Form.Item>
        <Form.Item name="roleId" label="角色" rules={[{required: true, message: '请选择角色'}]}>
          <Select loading={rolesLoading} disabled={rolesLoading || Boolean(rolesError)}
            notFoundContent="未找到匹配角色"
            options={availableRoles.map(role => ({value: role.roleId, label: `${role.roleName} · ${role.roleCode}`}))} />
        </Form.Item>
        <Form.Item name="assignmentType" label="绑定类型" rules={[{required: true}]}>
          <Select options={[
            {value: 'DIRECT', label: '直接绑定'}, {value: 'TEMPORARY', label: '临时绑定'},
          ]} />
        </Form.Item>
        <Form.Item label="绑定来源" extra="确认绑定时记录授权管理员，后续状态变更保留原来源。">
          <Typography.Text>管理员授权绑定</Typography.Text>
        </Form.Item>
        <Form.Item name="validFrom" label="生效时间" extra="使用 UTC 或带偏移的时间，未来生效的绑定会等待生效。" rules={[{required: true}, {
          validator: (_rule, value: string | undefined) => !value || canonicalUtcInstant(value)
            ? Promise.resolve() : Promise.reject(new Error('请输入 UTC 或含时区偏移的 ISO 时间')),
        }]}>
          <Input placeholder="2030-10-01T09:00:00+08:00" />
        </Form.Item>
        <Form.Item name="validTo" label="失效时间" dependencies={['validFrom']} rules={[({getFieldValue}) => ({
          validator: (_rule, value: string | undefined) => {
            if (!value?.trim()) return Promise.resolve()
            const to = canonicalUtcInstant(value)
            const from = canonicalUtcInstant(String(getFieldValue('validFrom') ?? ''))
            return to && (!from || utcInstantNanos(to) > utcInstantNanos(from)) ? Promise.resolve()
              : Promise.reject(new Error('请输入带偏移并晚于生效时间的值'))
          },
        })]}>
          <Input placeholder="留空表示长期有效" />
        </Form.Item>
        <Form.Item name="reason" label="绑定原因" rules={[{required: true, whitespace: true, max: 300, message: '请输入绑定原因'}]}>
          <Input.TextArea rows={2} maxLength={300} showCount />
        </Form.Item>
        <Form.Item name="ticketNo" label="外部工单号"><Input /></Form.Item>
        <Alert showIcon type="info" title="角色绑定提供激活资格，实际权限以当前已激活的角色为准。" />
        <Space style={{marginTop: 16}}>
          <Button type="primary" htmlType="submit" disabled={disabled || rolesLoading || Boolean(rolesError)} loading={saving}>确认新增</Button>
          <Button disabled={saving || Boolean(recovery)} onClick={onCancel}>取消</Button>
        </Space>
      </Form>
    </Modal>
  )
}
