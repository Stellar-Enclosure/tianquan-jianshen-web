import type { FeatureApiClient } from '../shared/FeatureApi'

export interface UserDirectoryView {
  readonly userId: string
  readonly identitySub: string
  readonly employeeNo?: string
  readonly realName?: string | null
  readonly username?: string | null
  readonly displayName?: string | null
  readonly mobile?: string | null
  readonly email?: string | null
  readonly gender?: MemberGender | null
  readonly avatarUrl?: string | null
  readonly accountStatus?: string | null
  readonly companyId?: string | null
  readonly companyName?: string | null
  readonly departmentId?: string | null
  readonly departmentName?: string | null
  readonly departmentPath?: string | null
  readonly positionId?: string | null
  readonly positionName?: string | null
  readonly joinedAt?: string | null
  readonly roleBindingCount?: number
  readonly status: string
  readonly authVersion: number
  readonly directorySnapshotVersion?: number
}

export interface DirectoryPage<T> {
  readonly items: readonly T[]
  readonly page: number
  readonly size: number
  readonly total: number
}

export interface UserDirectoryFilter {
  readonly query?: string
  readonly status?: string
  readonly orgUnitId?: string
  readonly companyId?: string
  readonly departmentId?: string
  readonly positionId?: string
  readonly page?: number
  readonly size?: number
}

export interface CreateUserCommand {
  readonly identitySub: string
  readonly status: string
}

export type MemberGender = 'MALE' | 'FEMALE' | 'UNDISCLOSED'

export interface MemberProfile {
  readonly realName: string
  readonly displayName?: string | null
  readonly email?: string | null
  readonly gender?: MemberGender | null
  readonly companyId: string
  readonly departmentId: string
  readonly positionId: string | null
}

export interface AccountCandidate {
  readonly identitySub: string
  readonly username: string
  readonly displayName: string | null
  readonly mobile: string
  readonly avatarUrl: string | null
  readonly accountStatus: string
  readonly availability: 'AVAILABLE' | 'CURRENT_ACCOUNT' | 'ALREADY_BOUND' | 'ACCOUNT_INACTIVE'
  readonly employeeNo: string | null
}

export interface PersonnelOrganization {
  readonly orgUnitId: string
  readonly type: string
  readonly name: string
  readonly parentId: string | null
  readonly path: string
}

export interface PersonnelOptions {
  readonly organizations: readonly PersonnelOrganization[]
  readonly positions: readonly {readonly positionId: string; readonly name: string; readonly orgUnitId: string}[]
}

export interface EmployeeNumberPattern {
  readonly prefixRule: string
  readonly sequenceDigits: number
}

export interface EmployeeNumberRule extends EmployeeNumberPattern {
  readonly version: number
  readonly previewEmployeeNo: string | null
  readonly length: number
  readonly timezone: string
}

export interface UpdateUserCommand {
  readonly identitySub: string
  readonly expectedAuthVersion: number
}

export interface UserStatusCommand {
  readonly status: string
  readonly reason: string
  readonly expectedAuthVersion: number
}

export interface OrganizationCommand {
  readonly type: string
  readonly code?: string
  readonly name: string
  readonly parentId: string | number | null
  readonly externalId?: string | null
  readonly validFrom: string
  readonly validTo: string | null
}

export interface OrganizationUpdateCommand {
  readonly type: string
  readonly name: string
  readonly parentId: string | number | null
  readonly externalId?: string | null
  readonly validFrom: string
  readonly validTo: string | null
  readonly expectedVersion: number
}

export interface PositionCommand {
  readonly code?: string
  readonly name: string
  readonly orgUnitId: string | number
  readonly externalId?: string | null
  readonly validFrom: string
  readonly validTo: string | null
}

export interface PositionUpdateCommand {
  readonly name: string
  readonly orgUnitId: string | number
  readonly externalId?: string | null
  readonly validFrom: string
  readonly validTo: string | null
  readonly expectedVersion: number
}

export interface UserOrganizationAssignmentView {
  readonly assignmentId: string
  readonly userId: string
  readonly orgUnitId: string
  readonly status: string
  readonly validFrom: string
  readonly validTo: string | null
  readonly sourceType: string
  readonly sourceId: string | null
  readonly reason: string | null
  readonly ticketNo: string | null
  readonly version: number
}

export interface UserPositionAssignmentView extends UserOrganizationAssignmentView {
  readonly positionId: string
  readonly primaryAssignment: boolean
}

export interface OrganizationAssignmentCommand {
  readonly orgUnitId: string | number
  readonly validFrom: string
  readonly validTo: string | null
  readonly reason: string
  readonly ticketNo: string
}

export interface PositionAssignmentCommand extends OrganizationAssignmentCommand {
  readonly positionId: string | number
  readonly primaryAssignment: boolean
}

export interface DirectorySnapshotCommand {
  readonly providerCode: string
  readonly snapshotVersion: number
  readonly checksum: string
  readonly generatedAt: string
  readonly payload: Readonly<Record<string, unknown>>
}

export interface DirectorySyncView {
  readonly snapshotId: string
  readonly outcome: string
  readonly counts: Readonly<Record<string, number>>
  readonly affectedUserCount: number
}

export interface OrganizationView {
  readonly orgUnitId: string
  readonly snapshotId: string | null
  readonly type: string
  readonly code: string
  readonly name: string
  readonly parentId: string | null
  readonly path: string
  readonly depth: number
  readonly status: string
  readonly externalId: string | null
  readonly validFrom: string
  readonly validTo: string | null
  readonly version: number
}

export interface PositionView {
  readonly positionId: string
  readonly snapshotId: string | null
  readonly code: string
  readonly name: string
  readonly orgUnitId: string
  readonly status: string
  readonly externalId: string | null
  readonly validFrom: string
  readonly validTo: string | null
  readonly version: number
}

const normalizeId = (value: string | number): string | number => (
  typeof value === 'string' ? value.trim() : value
)

const normalizeOrganizationAssignment = (command: OrganizationAssignmentCommand): OrganizationAssignmentCommand => ({
  orgUnitId: normalizeId(command.orgUnitId),
  validFrom: command.validFrom,
  validTo: command.validTo || null,
  reason: command.reason.trim(),
  ticketNo: command.ticketNo.trim(),
})

const normalizePositionAssignment = (command: PositionAssignmentCommand): PositionAssignmentCommand => ({
  ...normalizeOrganizationAssignment(command),
  positionId: normalizeId(command.positionId),
  primaryAssignment: command.primaryAssignment,
})

export const directoryApi = (client: FeatureApiClient) => ({
  users: (filters: UserDirectoryFilter = {}, signal?: AbortSignal) => client.request<DirectoryPage<UserDirectoryView>>(
    '/api/tianquan-jianshen/v1/iam/users',
    { query: {
      query: filters.query,
      status: filters.status,
      orgUnitId: filters.orgUnitId,
      companyId: filters.companyId,
      departmentId: filters.departmentId,
      positionId: filters.positionId,
      page: filters.page,
      size: filters.size,
    }, ...(signal ? {signal} : {}) },
  ),
  createUser: (command: CreateUserCommand) => client.request<UserDirectoryView>(
    '/api/tianquan-jianshen/v1/iam/users',
    { method: 'POST', body: command },
  ),
  user: (userId: string, signal?: AbortSignal) => client.request<UserDirectoryView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}`,
    ...(signal ? [{signal}] : []),
  ),
  personnelOptions: (signal?: AbortSignal) => client.request<PersonnelOptions>(
    '/api/tianquan-jianshen/v1/iam/users/personnel-options', {signal},
  ),
  accountCandidates: (mobile: string, currentUserId?: string, signal?: AbortSignal) => client.request<{readonly candidates: readonly AccountCandidate[]}>(
    '/api/tianquan-jianshen/v1/iam/users/login-account-candidates', {method: 'POST', body: {mobile, ...(currentUserId ? {currentUserId} : {})}, signal},
  ),
  createMember: (command: MemberProfile & {readonly identitySub: string}, idempotencyKey: string) => client.request<UserDirectoryView>(
    '/api/tianquan-jianshen/v1/iam/users', {method: 'POST', body: command, headers: {'Idempotency-Key': idempotencyKey}},
  ),
  updateMemberProfile: (userId: string, command: MemberProfile & {readonly expectedAuthVersion: number}) => client.request<UserDirectoryView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/profile`, {method: 'PUT', body: command},
  ),
  changeLoginAccount: (userId: string, command: UpdateUserCommand) => client.request<UserDirectoryView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/login-account`, {method: 'PUT', body: command},
  ),
  employeeNumberRule: (signal?: AbortSignal) => client.request<EmployeeNumberRule>(
    '/api/tianquan-jianshen/v1/iam/users/employee-number-rule', {signal},
  ),
  saveEmployeeNumberRule: (command: EmployeeNumberPattern & {readonly expectedVersion: number}) => client.request<EmployeeNumberRule>(
    '/api/tianquan-jianshen/v1/iam/users/employee-number-rule', {method: 'PUT', body: command},
  ),
  previewEmployeeNumberRule: (pattern: EmployeeNumberPattern, signal?: AbortSignal) => client.request<EmployeeNumberRule>(
    '/api/tianquan-jianshen/v1/iam/users/employee-number-rule/preview', {method: 'POST', body: pattern, signal},
  ),
  updateUser: (userId: string, command: UpdateUserCommand) => client.request<UserDirectoryView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}`,
    { method: 'PUT', body: command },
  ),
  deleteUser: (userId: string, expectedAuthVersion: number) => client.request<null>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}`,
    { method: 'DELETE', query: { expectedAuthVersion } },
  ),
  changeUserStatus: (userId: string, command: UserStatusCommand) => client.request<UserDirectoryView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/status`,
    { method: 'PUT', body: command },
  ),
  organizations: (parentId?: string) => client.request<readonly OrganizationView[]>(
    '/api/tianquan-jianshen/v1/iam/organizations',
    {query: {parentId}},
  ),
  createOrganization: (command: OrganizationCommand) => client.request<OrganizationView>(
    '/api/tianquan-jianshen/v1/iam/organizations',
    { method: 'POST', body: command },
  ),
  updateOrganization: (orgUnitId: string, command: OrganizationUpdateCommand) => client.request<OrganizationView>(
    `/api/tianquan-jianshen/v1/iam/organizations/${encodeURIComponent(orgUnitId)}`,
    { method: 'PUT', body: command },
  ),
  deleteOrganization: (orgUnitId: string, expectedVersion: number) => client.request<null>(
    `/api/tianquan-jianshen/v1/iam/organizations/${encodeURIComponent(orgUnitId)}`,
    { method: 'DELETE', query: { expectedVersion } },
  ),
  positions: (orgUnitId?: string) => client.request<readonly PositionView[]>(
    '/api/tianquan-jianshen/v1/iam/positions',
    {query: {orgUnitId}},
  ),
  createPosition: (command: PositionCommand) => client.request<PositionView>(
    '/api/tianquan-jianshen/v1/iam/positions',
    { method: 'POST', body: command },
  ),
  updatePosition: (positionId: string, command: PositionUpdateCommand) => client.request<PositionView>(
    `/api/tianquan-jianshen/v1/iam/positions/${encodeURIComponent(positionId)}`,
    { method: 'PUT', body: command },
  ),
  deletePosition: (positionId: string, expectedVersion: number) => client.request<null>(
    `/api/tianquan-jianshen/v1/iam/positions/${encodeURIComponent(positionId)}`,
    { method: 'DELETE', query: { expectedVersion } },
  ),
  organizationAssignments: (userId: string) => client.request<readonly UserOrganizationAssignmentView[]>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/organizations`,
  ),
  assignOrganization: (userId: string, command: OrganizationAssignmentCommand) => client.request<UserOrganizationAssignmentView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/organizations`,
    { method: 'POST', body: normalizeOrganizationAssignment(command) },
  ),
  revokeOrganization: (userId: string, assignmentId: string, expectedVersion: number) => client.request<null>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/organizations/${encodeURIComponent(assignmentId)}`,
    { method: 'DELETE', query: { expectedVersion } },
  ),
  positionAssignments: (userId: string) => client.request<readonly UserPositionAssignmentView[]>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/positions`,
  ),
  assignPosition: (userId: string, command: PositionAssignmentCommand) => client.request<UserPositionAssignmentView>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/positions`,
    { method: 'POST', body: normalizePositionAssignment(command) },
  ),
  revokePosition: (userId: string, assignmentId: string, expectedVersion: number) => client.request<null>(
    `/api/tianquan-jianshen/v1/iam/users/${encodeURIComponent(userId)}/positions/${encodeURIComponent(assignmentId)}`,
    { method: 'DELETE', query: { expectedVersion } },
  ),
  submitSnapshot: (command: DirectorySnapshotCommand) => client.request<DirectorySyncView>(
    '/api/tianquan-jianshen/v1/internal/directory-snapshots',
    { method: 'POST', body: command },
  ),
})
