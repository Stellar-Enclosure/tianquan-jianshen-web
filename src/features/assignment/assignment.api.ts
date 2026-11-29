import type { FeatureApiClient } from '../shared/FeatureApi'

export interface AssignmentView {
  readonly assignmentId: string
  readonly roleId: string
  readonly roleCode?: string | null
  readonly roleName?: string | null
  readonly applicationCode?: string | null
  readonly applicationName?: string | null
  readonly assignmentType: string
  readonly status: string
  readonly validFrom: string
  readonly validTo: string | null
  readonly sourceType: string
  readonly sourceId: string | null
  readonly sourceCategory?: 'SYSTEM_PRESET' | 'ADMIN_GRANT'
  readonly sourceDisplayName?: string | null
  readonly grantorId?: string | null
  readonly grantorName?: string | null
  readonly grantedAt?: string | null
  readonly version: number
}

export interface CreateAssignmentCommand {
  readonly roleId: string
  readonly validFrom: string
  readonly validTo: string | null
  readonly assignmentType: 'DIRECT' | 'TEMPORARY'
  readonly reason: string | null
  readonly ticketNo: string | null
  readonly expectedUserAuthVersion: number
}

export interface ChangeAssignmentCommand {
  readonly reason: string | null
  readonly ticketNo: string | null
  readonly expectedAssignmentVersion: number
  readonly expectedUserAuthVersion: number
}

export type AssignmentOperation = 'revoke' | 'suspend' | 'resume'

export const assignmentApi = (client: FeatureApiClient) => ({
  list: (userId: string, signal?: AbortSignal) => client.request<readonly AssignmentView[]>(
    `/api/tianquan-jianshen/v1/users/${encodeURIComponent(userId)}/role-assignments`,
    ...(signal ? [{signal}] : []),
  ),
  create: (userId: string, command: CreateAssignmentCommand, idempotencyKey: string) => client.request(
    `/api/tianquan-jianshen/v1/users/${encodeURIComponent(userId)}/role-assignments`,
    { method: 'POST', body: command, headers: { 'Idempotency-Key': idempotencyKey } },
  ),
  change: (
    userId: string,
    assignmentId: string,
    operation: AssignmentOperation,
    command: ChangeAssignmentCommand,
    idempotencyKey: string,
  ) => client.request(
    `/api/tianquan-jianshen/v1/users/${encodeURIComponent(userId)}/role-assignments/${encodeURIComponent(assignmentId)}/${operation}`,
    { method: 'POST', body: command, headers: { 'Idempotency-Key': idempotencyKey } },
  ),
})
