import {Form, Select, TreeSelect} from 'antd'
import {useMemo} from 'react'
import type {PersonnelOptions, PersonnelOrganization} from './directory.api'

export interface PersonnelSelection {
  readonly companyId?: string
  readonly departmentId?: string
  readonly positionId?: string
}

interface DepartmentNode {
  readonly value: string
  readonly title: string
  readonly searchText: string
  readonly selectable?: boolean
  readonly children?: DepartmentNode[]
}

const emptyOptions: PersonnelOptions = {organizations: [], positions: []}
const lower = (value: string) => value.toLocaleLowerCase()
export const containsText = (label: string, search: string) => lower(label).includes(lower(search.trim()))

export function personnelDirectory(options: PersonnelOptions = emptyOptions) {
  const organizations = new Map(options.organizations.map(item => [item.orgUnitId, item]))
  const positions = new Map(options.positions.map(item => [item.positionId, item]))
  const childrenByParent = new Map<string, PersonnelOrganization[]>()
  const companies = options.organizations.filter(item => item.type === 'ORG')
  for (const item of options.organizations) {
    if (!item.parentId || item.type !== 'DEPT') continue
    const siblings = childrenByParent.get(item.parentId) ?? []
    siblings.push(item)
    childrenByParent.set(item.parentId, siblings)
  }

  const includesDepartment = (deptId: string, ancestorId: string) => {
    const visited = new Set<string>()
    let current = organizations.get(deptId)
    while (current?.type === 'DEPT' && !visited.has(current.orgUnitId)) {
      if (current.orgUnitId === ancestorId || current.parentId === ancestorId) return true
      visited.add(current.orgUnitId)
      current = current.parentId ? organizations.get(current.parentId) : undefined
    }
    return false
  }

  const branches = (parentId: string, parentPath: string, ancestors: ReadonlySet<string>): DepartmentNode[] =>
    (childrenByParent.get(parentId) ?? []).filter(item => !ancestors.has(item.orgUnitId)).map(item => {
      const path = item.path || `${parentPath} / ${item.name}`
      return {
        value: item.orgUnitId,
        title: path,
        searchText: `${item.name} ${path}`,
        children: branches(item.orgUnitId, path, new Set([...ancestors, item.orgUnitId])),
      }
    })

  const departments = (companyId?: string, allowCompany = false) => companies
    .filter(company => !companyId || company.orgUnitId === companyId)
    .map((company): DepartmentNode => ({
      value: company.orgUnitId,
      title: allowCompany ? `${company.name} · 全部部门` : company.name,
      searchText: company.name,
      selectable: allowCompany,
      children: branches(company.orgUnitId, company.name, new Set([company.orgUnitId])),
    })).filter(company => Boolean(company.children?.length))

  const organizationChoices = options.organizations.map(item => ({value: item.orgUnitId, label: item.path || item.name}))
  const positionChoices = (selection: PersonnelSelection, exactDepartment: boolean) => options.positions
    .filter(position => selection.departmentId
      ? exactDepartment ? position.orgUnitId === selection.departmentId : includesDepartment(position.orgUnitId, selection.departmentId)
      : !selection.companyId || position.orgUnitId === selection.companyId || includesDepartment(position.orgUnitId, selection.companyId))
    .map(item => ({
      value: item.positionId,
      label: exactDepartment ? item.name : [item.name, organizations.get(item.orgUnitId)?.path].filter(Boolean).join(' · '),
    }))

  return {organizations, positions, companies, departments, organizationChoices, positionChoices, includesDepartment}
}

export const pickerSearch = (input: string, option?: {label: string}) => containsText(option?.label ?? '', input)

export function DirectoryPickers({options, value, onChange, disabled, mode}: {
  readonly options?: PersonnelOptions
  readonly value: PersonnelSelection
  readonly onChange: (selection: PersonnelSelection) => void
  readonly disabled?: boolean
  readonly mode: 'filter' | 'profile'
}) {
  const directory = useMemo(() => personnelDirectory(options), [options])
  const profile = mode === 'profile'
  const company = directory.companies.find(row => row.orgUnitId === value.companyId)
  const department = value.departmentId ? directory.organizations.get(value.departmentId) : undefined
  const companyId = company?.orgUnitId
  const departmentId = department?.type === 'DEPT' && (!companyId || directory.includesDepartment(department.orgUnitId, companyId))
    && (!profile || companyId) ? department.orgUnitId : undefined
  const positionOptions = directory.positionChoices({companyId, departmentId}, profile)
  return <>
    <Form.Item label={profile ? '所属公司' : '组织（公司）'} required={profile}>
      <Select
        aria-label={profile ? '所属公司' : '组织（公司）'}
        disabled={disabled}
        allowClear
        showSearch={{filterOption: pickerSearch}}
        placeholder={profile ? '请选择公司' : '全部公司'}
        notFoundContent="未找到匹配公司"
        value={companyId}
        options={directory.companies.map(item => ({value: item.orgUnitId, label: item.name}))}
        onChange={(companyId) => onChange({companyId})}
      />
    </Form.Item>
    <Form.Item label="所属部门" required={profile}>
      <TreeSelect<string>
        aria-label="所属部门"
        disabled={disabled || (profile && !companyId)}
        allowClear
        showSearch={{filterTreeNode: (search, node) => containsText(node.searchText, search)}}
        treeData={directory.departments(companyId, !profile)}
        value={departmentId}
        placeholder={profile ? '请选择部门' : '全部部门'}
        notFoundContent="未找到匹配部门"
        onChange={(departmentId) => {
          if (departmentId && !profile && directory.organizations.get(departmentId)?.type === 'ORG') {
            onChange({companyId: departmentId})
            return
          }
          onChange({...value, departmentId: departmentId || undefined, positionId: undefined})
        }}
      />
    </Form.Item>
    <Form.Item label="岗位">
      <Select
        aria-label="岗位"
        disabled={disabled || (profile && !departmentId)}
        allowClear
        showSearch={{filterOption: pickerSearch}}
        placeholder={profile ? '选择岗位（选填）' : '全部岗位'}
        notFoundContent="未找到匹配岗位"
        value={positionOptions.some(option => option.value === value.positionId) ? value.positionId : undefined}
        labelRender={({value: id, label}) => directory.positions.get(String(id))?.name || label}
        options={positionOptions}
        onChange={(positionId) => onChange({...value, positionId})}
      />
    </Form.Item>
  </>
}
