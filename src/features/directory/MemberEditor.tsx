import {ApiError} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {useMutation, useQuery} from '@tanstack/react-query'
import {Alert, Avatar, Button, Card, Descriptions, Form, Input, Modal, Select, Space, Typography} from 'antd'
import {useEffect, useRef, useState} from 'react'
import {useWritableFields} from '../../permissions/FieldCatalog'
import {DirectoryPickers, personnelDirectory, type PersonnelSelection} from './DirectoryPickers'
import type {AccountCandidate, directoryApi, MemberGender, MemberProfile, PersonnelOptions, UserDirectoryView} from './directory.api'

export type MemberEditorMode = 'create' | 'profile' | 'login'
type DirectoryApi = ReturnType<typeof directoryApi>
type ProfileFields = Pick<MemberProfile, 'realName' | 'displayName' | 'email' | 'gender'>

type Attempt =
  | {readonly kind: 'create'; readonly body: MemberProfile & {readonly identitySub: string}; readonly key: string}
  | {readonly kind: 'profile'; readonly body: MemberProfile & {readonly expectedAuthVersion: number}; readonly target: string}
  | {readonly kind: 'login'; readonly body: {readonly identitySub: string; readonly expectedAuthVersion: number}; readonly target: string}

const availability = {
  AVAILABLE: '可选择',
  ALREADY_BOUND: '已加入当前租户',
  CURRENT_ACCOUNT: '当前登录账号',
  ACCOUNT_INACTIVE: '账号未启用',
}

export const genderChoices: {value: MemberGender; label: string}[] = [
  {value: 'MALE', label: '男'},
  {value: 'FEMALE', label: '女'},
  {value: 'UNDISCLOSED', label: '不公开'},
]

const textValue = (value?: string | null) => value?.trim() || null
const phonePattern = /^(?:[1][3-9][0-9]{9}|\+[1-9][0-9]{6,14})$/

const titles = {create: '新增成员', profile: '编辑成员资料', login: '更换登录账号'}
const confirmLabels = {create: '确认新增', profile: '保存资料', login: '确认更换'}

export const isConflict = (error: unknown) => error instanceof ApiError && error.status === 409
export const isUnknownResult = (error: unknown) => !(error instanceof ApiError) || error.retryable

export function MemberEditor({
  mode, member, api, scope, options, optionsError, canWrite, onRetryOptions, onClose, onSuccess, onConflict, onPending,
}: {
  readonly mode: MemberEditorMode
  readonly member: UserDirectoryView | null
  readonly api: DirectoryApi
  readonly scope: readonly unknown[]
  readonly options?: PersonnelOptions
  readonly optionsError?: boolean
  readonly canWrite: boolean
  readonly onRetryOptions: () => void
  readonly onClose: () => void
  readonly onSuccess: (member: UserDirectoryView, mode: MemberEditorMode) => void
  readonly onConflict: () => void
  readonly onPending: (pending: boolean) => void
}) {
  const [form] = Form.useForm<ProfileFields>()
  const [mobile, setMobile] = useState('')
  const [phoneError, setPhoneError] = useState('')
  const [search, setSearch] = useState<{mobile: string; attempt: number} | null>(null)
  const searchAttempt = useRef(0)
  const [candidate, setCandidate] = useState<AccountCandidate | null>(null)
  const [unknown, setUnknown] = useState<Extract<Attempt, {kind: 'create'}> | null>(null)
  const submitting = useRef(false)
  const [selection, setSelection] = useState<PersonnelSelection>(() => ({
    companyId: member?.companyId || undefined,
    departmentId: member?.departmentId || undefined,
    positionId: member?.positionId || undefined,
  }))
  const [selectionError, setSelectionError] = useState('')
  const createWritable = useWritableFields('CreateUserCommandDTO')
  const profileWritable = useWritableFields('UpdateUserProfileDTO')
  const loginWritable = useWritableFields('UpdateUserCommandDTO')
  const candidateWritable = useWritableFields('LoginAccountCandidateQueryDTO')
  const hasMemberVersion = member !== null && Number.isSafeInteger(member.authVersion) && member.authVersion >= 0
  const canSubmit = canWrite && (mode === 'create' ? createWritable && candidateWritable
    : hasMemberVersion && (mode === 'profile' ? profileWritable : loginWritable && candidateWritable))
  const candidateQuery = useQuery({
    queryKey: [...scope, 'candidate', member?.userId, search],
    queryFn: ({signal}) => api.accountCandidates(search!.mobile, member?.userId, signal),
    enabled: canSubmit && search !== null && mode !== 'profile',
    gcTime: 0,
    staleTime: 0,
  })
  const rule = useQuery({
    queryKey: [...scope, 'employee-number-rule'],
    queryFn: ({signal}) => api.employeeNumberRule(signal),
    enabled: canSubmit && mode === 'create' && candidate !== null,
  })
  const mutation = useMutation({
    mutationFn: (attempt: Attempt) => {
      if (!canSubmit) throw new ApiError('当前账号无权保存成员资料', 403, 'AUTHORIZATION_DENIED')
      if (attempt.kind === 'create') return api.createMember(attempt.body, attempt.key)
      if (attempt.kind === 'profile') return api.updateMemberProfile(attempt.target, attempt.body)
      return api.changeLoginAccount(attempt.target, attempt.body)
    },
    onSuccess: (updated) => {
      setUnknown(null)
      onSuccess(updated, mode)
    },
    onError: (error, attempt) => {
      if (attempt.kind === 'create' && isUnknownResult(error)) setUnknown(attempt)
      if (isConflict(error) || (attempt.kind !== 'create' && isUnknownResult(error))) onConflict()
    },
    onSettled: () => {submitting.current = false},
  })
  useEffect(() => {
    onPending(mutation.isPending || unknown !== null)
    return () => onPending(false)
  }, [mutation.isPending, onPending, unknown])

  const frozen = mutation.isPending || unknown !== null
  const canAllocateNumber = Boolean(rule.data?.previewEmployeeNo) && rule.isSuccess
  const needsRefresh = isConflict(mutation.error) || (mode !== 'create' && mutation.isError && isUnknownResult(mutation.error))
  const unusable = !canSubmit || frozen || needsRefresh
  const dispatch = (attempt: Attempt) => {
    if (!canSubmit || submitting.current) return
    submitting.current = true
    mutation.mutate(attempt)
  }
  const lookUp = (value: string) => {
    if (unusable || mode === 'profile') return
    setCandidate(null)
    mutation.reset()
    const normalized = value.trim().replace(/[\s()-]/g, '')
    if (!phonePattern.test(normalized)) {
      setPhoneError('请输入完整手机号。国际号码请填写 + 和国家区号。')
      setSearch(null)
      return
    }
    setPhoneError('')
    searchAttempt.current += 1
    setSearch({mobile: normalized, attempt: searchAttempt.current})
  }

  const saveProfile = (fields: ProfileFields) => {
    if (unusable || !options || optionsError) return
    const {companyId, departmentId, positionId} = selection
    const directory = personnelDirectory(options)
    if (!companyId || !departmentId || directory.organizations.get(companyId)?.type !== 'ORG' ||
      !directory.includesDepartment(departmentId, companyId)) {
      setSelectionError('请选择所属公司及该公司下的部门。')
      return
    }
    if (positionId && directory.positions.get(positionId)?.orgUnitId !== departmentId) {
      setSelectionError('请选择当前部门下的岗位。')
      return
    }
    setSelectionError('')
    const body: MemberProfile = {
      realName: fields.realName.trim(), companyId, departmentId, positionId: positionId ?? null,
      ...(textValue(fields.displayName) !== textValue(member?.displayName) ? {displayName: textValue(fields.displayName)} : {}),
      ...(textValue(fields.email) !== textValue(member?.email) ? {email: textValue(fields.email)} : {}),
      ...((fields.gender ?? null) !== (member?.gender ?? null) ? {gender: fields.gender ?? null} : {}),
    }
    if (mode === 'create' && candidate && canAllocateNumber) {
      dispatch({kind: 'create', body: {...body, identitySub: candidate.identitySub}, key: crypto.randomUUID()})
    } else if (mode === 'profile' && member) {
      dispatch({kind: 'profile', body: {...body, expectedAuthVersion: member.authVersion}, target: member.userId})
    }
  }

  const confirm = () => {
    if (unusable) return
    if (mode === 'login') {
      if (member && candidate) dispatch({kind: 'login', target: member.userId,
        body: {identitySub: candidate.identitySub, expectedAuthVersion: member.authVersion}})
    } else {
      form.submit()
    }
  }

  const profileVisible = mode === 'profile' || (mode === 'create' && candidate !== null)
  const confirmVisible = profileVisible || (mode === 'login' && candidate !== null)
  const candidates = candidateQuery.data?.candidates ?? []

  return <Modal
    open title={titles[mode]} width={620} onCancel={onClose}
    keyboard={!frozen} closable={!frozen} mask={{closable: false}}
    footer={<Space>
      <Button disabled={frozen} onClick={onClose}>取消</Button>
      {confirmVisible && <Button type="primary" loading={mutation.isPending} onClick={confirm}
        disabled={unusable || (mode === 'create' && !canAllocateNumber) || (profileVisible && (!options || optionsError))}>
        {confirmLabels[mode]}
      </Button>}
    </Space>}
  >
    <Space orientation="vertical" size="middle" style={{width: '100%'}}>
      {!canSubmit && <Alert type="info" showIcon title="当前账号的字段权限不足，无法提交此操作。" />}
      {mode === 'login' && member && <>
        <Typography.Paragraph style={{margin: 0}}>
          更换用于此成员登录的身份账号，工号、公司部门、岗位及角色绑定保留。
        </Typography.Paragraph>
        <Descriptions size="small" title="当前登录账号" column={2} items={[
          {key: 'username', label: '用户名', children: member.username || '未设置'},
          {key: 'mobile', label: '手机号', children: member.mobile || '未设置'},
        ]} />
      </>}
      {mode !== 'profile' && <>
        <div>
          <label htmlFor="member-account-mobile">手机号</label>
          <Input.Search
            id="member-account-mobile" value={mobile} inputMode="tel" autoComplete="off" autoFocus
            placeholder="输入完整手机号" enterButton="搜索" disabled={unusable} loading={candidateQuery.isFetching}
            onChange={event => {
              setMobile(event.target.value)
              setCandidate(null)
              setSearch(null)
              setPhoneError('')
              mutation.reset()
            }}
            onSearch={lookUp}
          />
        </div>
        {phoneError && <Alert type="error" showIcon title={phoneError} />}
        {canSubmit && search && candidateQuery.isError &&
          <Alert type="error" showIcon
            title={candidateQuery.error instanceof ApiError && candidateQuery.error.status === 400
              ? '手机号格式不正确，请核对号码。' : '暂时无法查询登录账号，请重试。'}
            action={candidateQuery.error instanceof ApiError && candidateQuery.error.status === 400
              ? undefined : <Button onClick={() => {void candidateQuery.refetch()}}>重试</Button>} />}
        {canSubmit && search && candidateQuery.isSuccess && (candidates.length === 0
          ? <Alert type="info" showIcon title="未找到匹配的登录账号" description="请核对手机号后重新搜索。" />
          : candidates.map(account => <Card size="small" key={account.identitySub}>
            <Space align="center" wrap>
              <Avatar src={account.avatarUrl} aria-hidden="true">{(account.displayName || account.username).slice(0, 1)}</Avatar>
              <div>
                <Typography.Text strong>{account.displayName || account.username}</Typography.Text>
                <div><Typography.Text type="secondary">@{account.username} · {account.mobile}</Typography.Text></div>
              </div>
              {account.availability === 'AVAILABLE'
                ? <Button disabled={unusable || candidateQuery.isFetching || candidate?.identitySub === account.identitySub}
                    onClick={() => {form.resetFields(); setCandidate(account)}}>
                    {candidate?.identitySub === account.identitySub ? '已选择' : '选择账号'}
                  </Button>
                : <Typography.Text type="secondary">
                    {availability[account.availability]}{account.employeeNo ? ` · 工号 ${account.employeeNo}` : ''}
                  </Typography.Text>}
            </Space>
          </Card>))}
        {mode === 'login' && canSubmit && candidate && <Descriptions size="small" title="更换后的登录账号" column={2} items={[
          {key: 'username', label: '用户名', children: candidate.username},
          {key: 'mobile', label: '手机号', children: candidate.mobile},
        ]} />}
      </>}
      {profileVisible && <>
        {mode === 'create' && rule.isSuccess && !canAllocateNumber &&
          <Alert type="warning" showIcon title="当前工号规则已无可用号码，请先调整流水号位数。" />}
        {mode === 'create' && rule.isError &&
          <Alert type="error" showIcon title="暂时无法读取工号规则" action={<Button onClick={() => {void rule.refetch()}}>重试</Button>} />}
        <Descriptions size="small" column={2} items={[
          {key: 'employee', label: mode === 'create' ? '预计工号' : '工号',
            children: mode === 'create' ? rule.data?.previewEmployeeNo || '—' : member?.employeeNo || '—'},
          {key: 'username', label: '用户名', children: candidate?.username || member?.username || '—'},
          ...(mode === 'profile' ? [{key: 'mobile', label: '手机号', children: member?.mobile || '—'}] : []),
        ]} />
        {mode === 'create' && <Typography.Text type="secondary">确认新增时分配实际工号，成员默认启用。</Typography.Text>}
        {optionsError && <Alert type="error" showIcon title="无法读取公司、部门和岗位" action={<Button onClick={onRetryOptions}>重试</Button>} />}
        <Form form={form} layout="vertical" disabled={unusable} onFinish={saveProfile} initialValues={{
          realName: member?.realName ?? '', displayName: member?.displayName ?? '',
          email: member?.email ?? '', gender: member?.gender ?? undefined,
        }}>
          <Form.Item name="realName" label="姓名" rules={[{required: true, whitespace: true, message: '请输入姓名'}, {max: 128}]}>
            <Input autoComplete="off" maxLength={128} />
          </Form.Item>
          <Form.Item name="displayName" label="昵称" rules={[{max: 128}]}>
            <Input allowClear maxLength={128} />
          </Form.Item>
          <Form.Item name="email" label="邮箱" rules={[{type: 'email', message: '请输入有效邮箱'}, {max: 254}]}>
            <Input allowClear maxLength={254} />
          </Form.Item>
          <Form.Item name="gender" label="性别">
            <Select allowClear options={genderChoices} placeholder="使用登录账号资料" />
          </Form.Item>
          <Typography.Paragraph type="secondary">昵称、邮箱和性别仅用于当前租户，清空后使用登录账号资料。</Typography.Paragraph>
          <DirectoryPickers options={options} mode="profile" value={selection} disabled={unusable || !options || optionsError}
            onChange={value => {setSelection(value); setSelectionError('')}} />
          {selectionError && <Alert type="error" showIcon title={selectionError} />}
        </Form>
      </>}
      {unknown && <Alert type="warning" showIcon title="尚未收到新增结果"
        description="重试会核对同一笔新增请求，避免重复建立成员或分配工号。"
        action={<Button loading={mutation.isPending} disabled={!canSubmit} onClick={() => dispatch(unknown)}>重试原新增请求</Button>} />}
      {mutation.isError && !unknown && <Alert type="error" showIcon
        title={needsRefresh ? '成员资料或保存结果需要核对，请关闭后重新打开。' : '未能保存，请核对输入或稍后重试。'} />}
    </Space>
  </Modal>
}
