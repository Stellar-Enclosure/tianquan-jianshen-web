import {PageState} from '@stellar-enclosure/stellar-enclosure-web-shared'
import {Avatar, Button, Descriptions, Drawer, Space, Tag, Typography} from 'antd'
import type {ReactNode} from 'react'
import {ResourceGuard} from '../../permissions/ResourceGuard'
import {WorkbenchObjectLink} from '../../workbench/WorkbenchObjectLink'
import type {PersonnelOptions, UserDirectoryView} from './directory.api'
import {genderChoices} from './MemberEditor'
import {memberName, memberRolesPath, memberRolesTitle, memberStatusName} from './memberDirectoryState'
import {UserRelationsPanel} from './UserRelationsPanel'

export function MemberDetailDrawer({
  open, member, loading, error, options, onClose, onRetry, afterClose, actions, onOpenRoles, showRelations = true,
}: {
  readonly open: boolean
  readonly member?: UserDirectoryView
  readonly loading: boolean
  readonly error: unknown
  readonly options?: PersonnelOptions
  readonly onClose: () => void
  readonly onRetry: () => void
  readonly afterClose: () => void
  readonly actions?: ReactNode
  readonly onOpenRoles?: () => void
  readonly showRelations?: boolean
}) {
  return <Drawer open={open} title="成员详情" size="large" onClose={onClose} mask={{closable: true}}
    afterOpenChange={visible => {if (!visible) afterClose()}}>
    <PageState loading={loading} error={error} empty={!member} emptyDescription="暂无成员资料" onRetry={onRetry}>
      {member && <Space orientation="vertical" size="large" style={{width: '100%'}}>
        <Space wrap>
          <Avatar src={member.avatarUrl} size={46} aria-hidden="true">{memberName(member).slice(0, 1)}</Avatar>
          <div>
            <Typography.Title level={4} style={{margin: 0}}>{memberName(member)}</Typography.Title>
            {member.username && <Typography.Text type="secondary">@{member.username}</Typography.Text>}
          </div>
          <Tag color={member.status === 'ACTIVE' ? 'success' : 'default'}>{memberStatusName(member.status)}</Tag>
        </Space>
        {actions && <Space wrap>{actions}</Space>}
        <Descriptions title="成员资料" size="small" column={{xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2}} bordered items={[
          {key: 'realName', label: '姓名', children: member.realName || '未填写'},
          {key: 'employeeNo', label: '工号', children: member.employeeNo || '—'},
          {key: 'displayName', label: '昵称', children: member.displayName || '未设置'},
          {key: 'gender', label: '性别', children: genderChoices.find(item => item.value === member.gender)?.label || '未设置'},
          {key: 'email', label: '邮箱', children: member.email || '未设置'},
          {key: 'joinedAt', label: '加入日期', children: member.joinedAt || '—'},
        ]} />
        <Descriptions title="登录账号" size="small" column={{xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2}} bordered items={[
          {key: 'username', label: '用户名', children: member.username || '资料暂不可用'},
          {key: 'mobile', label: '手机号', children: member.mobile || '未设置'},
          {key: 'accountStatus', label: '账号状态', children: memberStatusName(member.accountStatus)},
        ]} />
        <Descriptions title="组织与岗位" size="small" column={{xs: 1, sm: 2, md: 2, lg: 2, xl: 2, xxl: 2}} bordered items={[
          {key: 'company', label: '所属公司', children: member.companyName || '未设置'},
          {key: 'position', label: '岗位', children: member.positionName || '未设置'},
          {key: 'department', label: '所属部门', span: 'filled', children: member.departmentPath || member.departmentName || '未设置'},
        ]} />
        <ResourceGuard resourceKey="tianquan-jianshen.page.assignments">
          <Space wrap>
            <Typography.Text>{member.roleBindingCount === undefined ? '查看角色资格' : `${member.roleBindingCount} 项有效绑定`}</Typography.Text>
            {onOpenRoles && <WorkbenchObjectLink to={memberRolesPath(member.userId)} tabTitle={memberRolesTitle(member)}
              onActivate={onOpenRoles}>角色绑定</WorkbenchObjectLink>}
          </Space>
        </ResourceGuard>
        {showRelations && <UserRelationsPanel userId={member.userId} authVersion={member.authVersion}
          options={options} readOnly={member.status === 'ARCHIVED'} />}
      </Space>}
      {error && !loading ? <Button onClick={onRetry}>重试详情</Button> : null}
    </PageState>
  </Drawer>
}
