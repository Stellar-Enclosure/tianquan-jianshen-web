import {createContext, useContext, type PropsWithChildren} from 'react'
import {useQuery} from '@tanstack/react-query'
import {useRbac3Authorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {
  catalogScopeKey,
  evaluateFieldAccess,
  isCatalogScope,
  isSnapshotCurrent,
  loadFieldCatalog,
  type BackendFieldCatalog,
  type PermissionSnapshot,
  type PermissionSnapshotBinding,
} from '@stellar-enclosure/stellar-enclosure-web-shared/permissions'
import {useFeatureApi} from '../features/shared/FeatureApi'
import {inputFields} from './fieldReferences'
import {resourceReferences} from './resources'

export const FieldCatalogContext = createContext<BackendFieldCatalog | null>(null)

const isCatalogCurrentForSnapshot = (
  catalog: BackendFieldCatalog | null,
  snapshot: PermissionSnapshot,
): catalog is BackendFieldCatalog =>
  Boolean(
    catalog
    && isCatalogScope(catalog.catalogScope)
    && catalogScopeKey(catalog.catalogScope) === catalogScopeKey(snapshot.catalogScope)
    && catalog.catalogVersion === snapshot.catalogVersion
    && catalog.fields
    && typeof catalog.fields === 'object'
    && !Array.isArray(catalog.fields),
  )

const isFieldWritable = (
  key: string,
  catalog: BackendFieldCatalog | null,
  snapshot: PermissionSnapshot | null,
  binding: PermissionSnapshotBinding | null,
): boolean => {
  if (!isSnapshotCurrent(snapshot, binding)) return false
  if (!isCatalogCurrentForSnapshot(catalog, snapshot)) return true
  if (!Object.hasOwn(catalog.fields, key)) return true
  return evaluateFieldAccess(key, catalog, snapshot, binding).writable
}

const isFieldPlainReadable = (
  key: string,
  catalog: BackendFieldCatalog | null,
  snapshot: PermissionSnapshot | null,
  binding: PermissionSnapshotBinding | null,
): boolean => {
  if (!isSnapshotCurrent(snapshot, binding)) return false
  if (!isCatalogCurrentForSnapshot(catalog, snapshot)) return true
  if (!Object.hasOwn(catalog.fields, key)) return true
  return evaluateFieldAccess(key, catalog, snapshot, binding).read === 'PLAIN'
}

export const FieldCatalogProvider = ({children}: PropsWithChildren) => {
  const {status, binding} = useRbac3Authorization()
  const client = useFeatureApi()
  const query = useQuery({queryKey: ['rbac-field-catalog', binding], enabled: status === 'READY', staleTime: 30_000, retry: false,
    queryFn: ({signal}) => loadFieldCatalog(resourceReferences.filter(reference =>
      ['FORM_FIELD', 'TABLE_FIELD', 'DETAIL_FIELD'].includes(reference.usage)).map(reference => reference.key), query =>
      client.request<BackendFieldCatalog>(`/api/v1/authorization/field-catalog?${query}`, {signal}))})
  return <FieldCatalogContext.Provider value={status === 'READY' && !query.error ? query.data ?? null : null}>{children}</FieldCatalogContext.Provider>
}

export const useWritableFieldKeys = (keys: readonly string[]): boolean => {
  const catalog = useContext(FieldCatalogContext)
  const {status, snapshot, binding} = useRbac3Authorization()
  const currentSnapshot = status === 'READY' ? snapshot : null
  return keys.length > 0 && keys.every(key => isFieldWritable(key, catalog, currentSnapshot, binding))
}

export const useWritableFields = (...dtos: readonly (keyof typeof inputFields)[]): boolean =>
  useWritableFieldKeys(dtos.flatMap(dto => inputFields[dto]))

export const usePlainReadFields = (keys: readonly string[]): boolean => {
  const catalog = useContext(FieldCatalogContext)
  const {status, snapshot, binding} = useRbac3Authorization()
  const currentSnapshot = status === 'READY' ? snapshot : null
  return keys.length > 0 && keys.every(key => isFieldPlainReadable(key, catalog, currentSnapshot, binding))
}
