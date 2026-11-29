import type {UserDirectoryFilter, UserDirectoryView} from './directory.api'

export const emptyMemberFilter: UserDirectoryFilter = {page: 0, size: 20}

export const memberStatuses = [
  {value: 'INVITED', label: '待邀请'},
  {value: 'ACTIVE', label: '启用'},
  {value: 'LOCKED', label: '锁定'},
  {value: 'DISABLED', label: '停用'},
  {value: 'ARCHIVED', label: '已归档'},
]

export const memberStatusName = (status?: string | null) => memberStatuses.find(item => item.value === status)?.label ?? '未知'
export const memberName = (user: UserDirectoryView) => user.realName || user.displayName || user.username || '成员'
export const memberRolesPath = (id: string) => `/iam/users/${encodeURIComponent(id)}/role-assignments`
export const memberRolesTitle = (user: UserDirectoryView) => `角色绑定 · ${memberName(user)}`.replace(/\p{Cc}/gu, ' ').slice(0, 120)

export interface MemberDirectoryState {
  readonly draft: UserDirectoryFilter
  readonly submitted: UserDirectoryFilter
  readonly focus?: string
  readonly tableScroll?: number
  readonly pageScroll?: number
}

export const memberDirectoryStateKey = (scope: string | null, tenant: string | null) =>
  ['tianquan-jianshen', 'member-directory-ui', scope, tenant] as const
