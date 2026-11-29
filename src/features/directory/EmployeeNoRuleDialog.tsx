import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query'
import {Alert, Button, Descriptions, Form, Input, InputNumber, Modal, Space, Spin, Typography} from 'antd'
import {useEffect, useState} from 'react'
import {useWritableFieldKeys, useWritableFields} from '../../permissions/FieldCatalog'
import {inputFields} from '../../permissions/fieldReferences'
import type {directoryApi, EmployeeNumberPattern, EmployeeNumberRule} from './directory.api'
import {isConflict} from './MemberEditor'

interface Props {
  readonly api: ReturnType<typeof directoryApi>
  readonly scope: readonly unknown[]
  readonly canWrite: boolean
  readonly onClose: () => void
  readonly onPending: (pending: boolean) => void
}

const expandedPrefix = (value: string) => value.replace(/\{YYYY\}/g, '0000').replace(/\{(?:YY|MM|DD)\}/g, '00')
const validPrefix = /^[a-zA-Z0-9_-]*$/
const previewFields = inputFields.EmployeeNumberRuleCommandDTO.filter(key => !key.endsWith('.expectedVersion'))

export function EmployeeNoRuleDialog(props: Props) {
  const rule = useQuery({
    queryKey: [...props.scope, 'employee-number-rule'],
    queryFn: ({signal}) => props.api.employeeNumberRule(signal),
    enabled: props.canWrite,
  })
  if (rule.data) {
    return <EmployeeNoRuleForm {...props} key={rule.data.version} initial={rule.data}
      onReload={() => {void rule.refetch()}} />
  }
  return <Modal open title="工号规则" footer={null} onCancel={props.onClose} mask={{closable: false}}>
    {rule.isError
      ? <Alert type="error" showIcon title="工号规则读取失败"
          action={<Button onClick={() => {void rule.refetch()}}>重试</Button>} />
      : props.canWrite ? <Spin aria-label="正在读取工号规则" /> : <Alert type="warning" title="当前账号无权管理工号规则" />}
  </Modal>
}

function EmployeeNoRuleForm({api, scope, canWrite, onClose, onPending, initial, onReload}: Props & {
  readonly initial: EmployeeNumberRule
  readonly onReload: () => void
}) {
  const [prefixRule, setPrefix] = useState(initial.prefixRule)
  const [sequenceDigits, setDigits] = useState<number | null>(initial.sequenceDigits)
  const [pendingPreview, setPendingPreview] = useState<EmployeeNumberPattern | null>(null)
  const queryClient = useQueryClient()
  const previewWritable = useWritableFieldKeys(previewFields)
  const ruleWritable = useWritableFields('EmployeeNumberRuleCommandDTO')
  const allowPreview = canWrite && previewWritable
  const allowSave = allowPreview && ruleWritable
  const expanded = expandedPrefix(prefixRule)
  const valid = validPrefix.test(expanded) && Number.isInteger(sequenceDigits) && (sequenceDigits ?? 0) >= 1 &&
    (sequenceDigits ?? 0) <= 16 && expanded.length + (sequenceDigits ?? 0) <= 16
  const pristine = prefixRule === initial.prefixRule && sequenceDigits === initial.sequenceDigits
  const currentPreview = pendingPreview?.prefixRule === prefixRule && pendingPreview.sequenceDigits === sequenceDigits

  useEffect(() => {
    if (!allowPreview || !valid || pristine || sequenceDigits === null) return
    const timer = window.setTimeout(() => setPendingPreview({prefixRule, sequenceDigits}), 250)
    return () => window.clearTimeout(timer)
  }, [allowPreview, valid, pristine, prefixRule, sequenceDigits])

  const preview = useQuery({
    queryKey: [...scope, 'employee-number-preview', pendingPreview],
    queryFn: ({signal}) => api.previewEmployeeNumberRule(pendingPreview!, signal),
    enabled: allowPreview && valid && !pristine && currentPreview,
    gcTime: 0,
  })
  const mutation = useMutation({
    mutationFn: (pattern: EmployeeNumberPattern) => api.saveEmployeeNumberRule({...pattern, expectedVersion: initial.version}),
    onSuccess: (saved) => {
      queryClient.setQueryData([...scope, 'employee-number-rule'], saved)
      onClose()
    },
  })
  useEffect(() => {
    onPending(mutation.isPending)
    return () => onPending(false)
  }, [mutation.isPending, onPending])
  const shown = pristine ? initial : currentPreview && preview.isSuccess ? preview.data : undefined
  const disabled = !allowPreview || mutation.isPending || isConflict(mutation.error)

  return <Modal
    open title="工号规则" width={530} onCancel={onClose} keyboard={!mutation.isPending}
    closable={!mutation.isPending} mask={{closable: false}} confirmLoading={mutation.isPending}
    cancelButtonProps={{disabled: mutation.isPending}} cancelText="取消" okText="保存规则"
    okButtonProps={{disabled: !allowSave || disabled || !valid || pristine || !shown}}
    onOk={() => {
      if (allowSave && !disabled && valid && sequenceDigits !== null && shown) mutation.mutate({prefixRule, sequenceDigits})
    }}
  >
    <Space orientation="vertical" size="middle" style={{width: '100%'}}>
      <Typography.Paragraph style={{margin: 0}}>设置当前租户后续新增成员的工号。现有工号保持不变。</Typography.Paragraph>
      {!allowSave && <Alert type="info" showIcon title="当前账号无权保存工号规则。" />}
      <Form layout="vertical" disabled={disabled}>
        <Form.Item label="前缀规则" htmlFor="employee-prefix" extra="支持字母、数字、连字符、下划线和 {YYYY}、{YY}、{MM}、{DD}。">
          <Input value={prefixRule} id="employee-prefix" maxLength={48} onChange={event => setPrefix(event.target.value)} />
        </Form.Item>
        <Form.Item label="流水号位数" htmlFor="employee-digits">
          <InputNumber id="employee-digits" min={1} max={16} precision={0} value={sequenceDigits} onChange={setDigits} />
        </Form.Item>
      </Form>
      {!valid && <Alert type="error" showIcon title={validPrefix.test(expanded)
        ? '流水号需为 1–16 位，展开后的工号总长最多 16 位。' : '前缀包含不支持的字符或日期占位符。'} />}
      {valid && !pristine && currentPreview && preview.isError &&
        <Alert type="error" showIcon title="无法生成工号预览。请检查流水号位数或重试。"
          action={<Button onClick={() => {void preview.refetch()}}>重试</Button>} />}
      {valid && <Descriptions size="small" column={1} items={[
        {key: 'preview', label: '工号预览', children: shown?.previewEmployeeNo || (pristine || preview.isError ? '—' : '正在预览…')},
        {key: 'digits', label: '总长度', children: `${shown?.length || expanded.length + (sequenceDigits ?? 0)} / 16 位`},
        {key: 'zone', label: '日期时区', children: initial.timezone},
      ]} />}
      {pristine && !initial.previewEmployeeNo &&
        <Alert type="warning" showIcon title="当前工号规则已无可用号码，可增加流水号位数。" />}
      <Typography.Text type="secondary">流水号保留前导零，预览不会占用工号。</Typography.Text>
      {mutation.isError && <Alert type="error" showIcon
        title={isConflict(mutation.error) ? '其他管理员已更新工号规则。' : '工号规则保存失败，请稍后重试。'}
        action={isConflict(mutation.error) ? <Button onClick={onReload}>读取最新规则</Button> : undefined} />}
    </Space>
  </Modal>
}
