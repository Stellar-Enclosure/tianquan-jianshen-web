import {readFileSync} from 'node:fs'
import {expect, test, type Page, type Route} from '@playwright/test'
import {about, appBase, approvePublicLogin, installAppFixture, permissionSnapshot} from './fixtures/publicOAuth'

const apiRoot = '/api/tianquan-jianshen/v1/iam'
const catalogRoot = '/api/v1/permission-catalogs'
const target = permissionSnapshot.catalogScope
const roleId = '9007199254740993'
const roleList = {
  roleId, applicationId: '71', roleCode: 'REVIEWER', roleName: '订单复核角色',
  roleType: 'POSITION', riskLevel: 'LOW', privileged: false, status: 'DISABLED', version: 23,
}
const roleDetails = {
  roleId, applicationId: '71', roleName: roleList.roleName, status: 'DISABLED',
  landingRouteId: '502', landingPriority: 8, maximumAssignmentDays: 60, version: 23,
}
const success = (route: Route, data: unknown) => route.fulfill({json: {success: true, code: 10000, data}})
const deny = (route: Route, status: number, code: string) => route.fulfill({status, json: {success: false, error: {code}}})

interface FieldDeclaration {
  readonly key: string
  readonly type: string
  readonly access: string
  readonly fieldPolicy?: {readonly write?: unknown}
}

const fieldsFromProducer = () => {
  const path = process.env.PAC_BACKEND_MANIFEST
  if (!path) throw new Error('PAC_BACKEND_MANIFEST must point to the Java producer FULL manifest')
  const manifest = JSON.parse(readFileSync(path, 'utf8')) as {resources: readonly FieldDeclaration[]}
  return new Map(manifest.resources.filter(item => item.type === 'FIELD').map(item => [item.key, item]))
}

async function openWithFixture(
  page: Page, path: string, permissionCodes: string[],
  handle: (route: Route, url: URL) => Promise<void>,
) {
  const fields = fieldsFromProducer()
  const login = await approvePublicLogin(page)
  await installAppFixture(page, async (route, url) => {
    login.checkBusinessRequest(route)
    switch (url.pathname) {
      case '/api/v1/authorization/effective-permissions':
        return success(route, {...permissionSnapshot, permissionCodes, snapshotExpiresAt: new Date(Date.now() + 600_000).toISOString()})
      case '/api/v1/auth/about':
        return success(route, {...about, currentApplicationCode: 'tianquan-jianshen'})
      case '/api/v1/authorization/field-catalog': {
        const projections = url.searchParams.getAll('keys').flatMap(key => {
          const field = fields.get(key)
          return field ? [[key, {access: field.access, fieldPolicy: field.fieldPolicy, inputBinding: Boolean(field.fieldPolicy?.write)}]] : []
        })
        return success(route, {catalogScope: target, catalogVersion: '1', fields: Object.fromEntries(projections)})
      }
      default:
        return handle(route, url)
    }
  })
  await page.goto(appBase + path)
  await login.complete()
}

test('edits only the role name and sends unchanged protected fields with the detail version', async ({page}) => {
  const writes: unknown[] = []
  let detailReads = 0
  await openWithFixture(page, 'iam/roles', ['system:role:read', 'system:role:update'], async (route, url) => {
    if (url.pathname === apiRoot + '/roles') {
      return success(route, [{...roleList, roleName: writes.length ? '复核角色（改名）' : roleList.roleName}])
    }
    expect(url.pathname).toBe(apiRoot + '/roles/' + roleId)
    if (route.request().method() === 'PUT') {
      writes.push(route.request().postDataJSON())
      return success(route, {roleId, version: 24})
    }
    detailReads++
    return success(route, roleDetails)
  })
  const row = page.getByRole('row').filter({hasText: roleList.roleName})
  await row.getByRole('button', {name: /^编\s*辑$/}).click()
  const dialog = page.getByRole('dialog')
  const name = dialog.getByLabel('角色名称')
  await expect(name).toHaveValue(roleDetails.roleName)
  await name.fill('复核角色（改名）')
  await dialog.getByRole('button', {name: /^保\s*存$/}).click()
  await expect(page.getByText('复核角色（改名）', {exact: true})).toBeVisible()
  expect(detailReads).toBe(1)
  expect(writes).toEqual([{
    roleName: '复核角色（改名）', status: 'DISABLED', landingRouteId: '502',
    landingPriority: 8, maximumAssignmentDays: 60, expectedRoleVersion: 23,
  }])
})

test('keeps legacy role rows available and blocks save when role details return 404', async ({page}) => {
  const methods: string[] = []
  await openWithFixture(page, 'iam/roles', ['system:role:read', 'system:role:update'], async (route, url) => {
    if (url.pathname === apiRoot + '/roles') return success(route, [roleList])
    expect(url.pathname).toBe(apiRoot + '/roles/' + roleId)
    methods.push(route.request().method())
    return deny(route, 404, 'RESOURCE_NOT_FOUND')
  })
  await page.getByRole('row').filter({hasText: roleList.roleName}).getByRole('button', {name: /^编\s*辑$/}).click()
  await expect(page.getByText('角色详情不可用于编辑')).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('button', {name: /^保\s*存$/})).toBeDisabled()
  await expect(page.getByRole('row').filter({hasText: roleList.roleName})).toBeVisible()
  expect(methods).toEqual(['GET'])
})

test('shares a selected code between button and API and reviews an actual conflict without replay', async ({page}) => {
  await page.setViewportSize({width: 560, height: 780})
  const grantPath = '/api/v1/roles/' + roleId + '/permissions'
  const writes: unknown[] = []
  let readsAfterConflict = 0
  const definition = {id: '201', key: 'orders:read', producerId: 'orders-java/api', state: 'ACTIVE',
    version: '4', type: null, meaning: '读取订单', activeProducerVersion: '1'}
  const declared = [
    {...definition, id: '211', key: 'orders.page.detail', type: 'PAGE', meaning: '订单详情页'},
    {...definition, id: '212', key: 'orders.button.view', type: 'BUTTON', meaning: '查看订单'},
    {...definition, id: '213', key: 'orders.api.detail', type: 'API', meaning: '订单详情接口'},
  ]
  await openWithFixture(page, 'iam/roles/' + roleId + '/permissions', [
    'system:role:read', 'system:permission-catalog:read', 'system:role-permission:read', 'system:role-permission:manage',
  ], async (route, url) => {
    if (url.pathname === apiRoot + '/roles') return success(route, [roleList])
    if (url.pathname === grantPath) {
      if (route.request().method() === 'PUT') {
        writes.push(route.request().postDataJSON())
        return deny(route, 409, 'AUTH_MUTATION_CONFLICT')
      }
      if (writes.length) readsAfterConflict++
      return success(route, {target, roleId, version: writes.length ? '8' : '7', catalogVersion: '1', permissions: []})
    }
    switch (url.pathname) {
      case catalogRoot + '/scopes':
        return success(route, {scopes: [{scope: target, applicationId: '71', producerCount: 1}], nextAfterId: null})
      case catalogRoot + '/producers':
        return success(route, {target, activeRevision: '1', producers: [{
          producerId: definition.producerId, kind: 'JAVA', activeProducerVersion: '1',
        }]})
      case catalogRoot + '/definitions': {
        const kind = url.searchParams.get('kind')
        return success(route, {target, kind, definitions: kind === 'RESOURCE' ? declared : [definition], nextAfterId: null})
      }
      default: {
        const identity = declared.find(item => url.pathname === catalogRoot + '/definitions/RESOURCE/' + item.id)
        if (!identity) throw new Error('Unexpected catalog read: ' + url.pathname)
        return success(route, {identity, activeProducerVersion: '1', activeDefinition: {
          key: identity.key, type: identity.type, access: 'PROTECTED',
          target: {pageKey: 'orders.page.detail', paths: ['/orders/{id}'], methods: ['GET']},
          requirement: {mode: 'ALL', codes: ['orders:read']},
        }})
      }
    }
  })
  await expect(page).toHaveURL(new RegExp('/iam/roles/' + roleId + '/permissions$'))
  await page.getByRole('tab', {name: '按钮'}).click()
  const checkbox = page.getByRole('checkbox', {name: /orders:read/})
  await expect(checkbox).toBeEnabled()
  await checkbox.press('Space')
  await expect(checkbox).toBeChecked()
  await page.getByRole('tab', {name: 'API', exact: true}).click()
  await expect(checkbox).toBeChecked()
  const review = page.getByRole('button', {name: '复核授权'})
  await review.press('Enter')
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByText('orders:read', {exact: true})).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  expect(writes).toEqual([])
  await review.press('Enter')
  await dialog.getByRole('button', {name: '确认提交'}).press('Enter')
  await expect(page.getByText('版本已变化，草稿未自动覆盖新版本')).toBeVisible()
  await expect(review).toBeDisabled()
  await expect(checkbox).toBeChecked()
  await expect.poll(() => readsAfterConflict).toBeGreaterThan(0)
  expect(writes).toEqual([{target, permissionCodes: ['orders:read'], expectedVersion: '7', validFrom: null, validTo: null}])
})

test('refuses a direct role-grant route before requesting role or catalog data', async ({page}) => {
  const extraReads: string[] = []
  await openWithFixture(page, 'iam/roles/' + roleId + '/permissions', ['system:role:read'], async (route, url) => {
    extraReads.push(url.pathname)
    return deny(route, 403, 'PERMISSION_DENIED')
  })
  await expect(page.getByText('无权访问此页面', {exact: true})).toBeVisible()
  expect(extraReads).toEqual([])
})

test('searches tenant members and verifies a login account change without changing the member', async ({page}, testInfo) => {
  await page.setViewportSize({width: 1536, height: 900})
  const userId = '9007199254740999'
  const employeeNo = 'YG26001001'
  const member = {
    userId, identitySub: 'idp:old', authVersion: 7, status: 'ACTIVE', employeeNo,
    realName: '陈宁', displayName: '小陈', username: 'chenning',
    mobile: '+8618600000001', email: 'chen@example.test', gender: 'UNDISCLOSED', avatarUrl: null,
    accountStatus: 'ACTIVE', companyId: '17', companyName: '星垣科技', departmentId: '19',
    departmentName: '平台组', departmentPath: '星垣科技 / 研发中心 / 工程部 / 平台组',
    positionId: '25', positionName: '平台工程师', joinedAt: '2026-11-28', roleBindingCount: 1,
  }
  let current = member
  const listQueries: URLSearchParams[] = []
  const searches: unknown[] = []
  const changes: unknown[] = []
  const directory = apiRoot + '/users'
  await openWithFixture(page, 'iam/users', ['system:user:read', 'system:user:manage', 'system:role-assignment:read'], async (route, url) => {
    if (url.pathname === directory + '/personnel-options') {
      return success(route, {
        organizations: [
          {orgUnitId: '17', type: 'ORG', name: '星垣科技', parentId: null, path: '星垣科技'},
          {orgUnitId: '18', type: 'DEPT', name: '研发中心', parentId: '17', path: '星垣科技 / 研发中心'},
          {orgUnitId: '21', type: 'DEPT', name: '工程部', parentId: '18', path: '星垣科技 / 研发中心 / 工程部'},
          {orgUnitId: '19', type: 'DEPT', name: '平台组', parentId: '21', path: member.departmentPath},
        ],
        positions: [{positionId: '25', name: '平台工程师', orgUnitId: '19'}],
      })
    }
    if (url.pathname === directory) {
      listQueries.push(url.searchParams)
      return success(route, {items: [current], page: 0, size: 20, total: 1})
    }
    if (url.pathname === directory + '/login-account-candidates') {
      const request = route.request().postDataJSON()
      searches.push(request)
      return success(route, {candidates: request.mobile === '18600000002' ? [{
        identitySub: 'idp:new', username: 'chenning.work', displayName: '陈宁工作账号',
        mobile: '+8618600000002', availability: 'AVAILABLE', accountStatus: 'ACTIVE', avatarUrl: null, employeeNo: null,
      }] : []})
    }
    if (url.pathname === directory + '/' + userId + '/login-account') {
      changes.push(route.request().postDataJSON())
      current = {...member, identitySub: 'idp:new', username: 'chenning.work', mobile: '+8618600000002', authVersion: 8}
      return success(route, current)
    }
    if (url.pathname === directory + '/' + userId) return success(route, current)
    if (url.pathname === '/api/tianquan-jianshen/v1/users/' + userId + '/role-assignments') {
      return success(route, [{assignmentId: '81', roleId: '82', roleCode: 'REVIEW', roleName: '订单复核',
        applicationCode: 'orders', applicationName: '订单管理', assignmentType: 'DIRECT', status: 'ACTIVE',
        sourceCategory: 'SYSTEM_PRESET', sourceType: 'BOOTSTRAP', sourceDisplayName: '系统预制',
        sourceId: null, validFrom: '2026-11-28T00:00:00Z', validTo: null, version: 1}])
    }
    return deny(route, 404, 'RESOURCE_NOT_FOUND')
  })

  const memberRow = page.getByRole('row').filter({hasText: employeeNo})
  await expect(memberRow).toBeVisible()
  await expect(memberRow).not.toContainText(userId)
  const queryCount = listQueries.length
  const popup = () => page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-tree-select-dropdown:not(.ant-select-dropdown-hidden)')
  await page.getByRole('combobox', {name: '组织（公司）'}).fill('垣科')
  await popup().getByText('星垣科技', {exact: true}).click()
  await page.getByRole('combobox', {name: '所属部门'}).fill('工程部')
  await popup().getByText('星垣科技 / 研发中心 / 工程部', {exact: true}).click()
  await page.getByRole('combobox', {name: '岗位'}).fill('平台工')
  await popup().getByText(/^平台工程师/).click()
  expect(listQueries).toHaveLength(queryCount)
  await page.getByLabel('关键词').fill(employeeNo)
  await page.getByRole('button', {name: /^查\s*询$/}).click()
  await expect.poll(() => listQueries.at(-1)?.get('query')).toBe(employeeNo)
  expect(listQueries.at(-1)?.get('companyId')).toBe('17')
  expect(listQueries.at(-1)?.get('departmentId')).toBe('21')
  expect(listQueries.at(-1)?.get('positionId')).toBe('25')
  await expect(popup()).toHaveCount(0)
  if (process.env.JIANSHEN_CAPTURE_V5 === '1') await page.screenshot({path: testInfo.outputPath('member-list.png'), animations: 'disabled'})

  await page.getByRole('button', {name: '新增成员'}).click()
  const create = page.getByRole('dialog', {name: '新增成员'})
  await expect(create.getByLabel('手机号')).toBeEmpty()
  await expect(create.getByRole('button', {name: '确认新增'})).toHaveCount(0)
  expect(searches).toHaveLength(0)
  await create.getByRole('button', {name: /^取\s*消$/}).click()

  await memberRow.getByRole('button', {name: /^详\s*情$/}).click()
  const drawer = page.getByRole('dialog', {name: '成员详情'})
  await expect(drawer.getByText(member.departmentPath)).toBeVisible()
  await drawer.getByRole('button', {name: '更换登录账号'}).click()
  const dialog = page.getByRole('dialog', {name: '更换登录账号'})
  await expect(dialog.getByText(member.username, {exact: true})).toBeVisible()
  await dialog.getByLabel('手机号').fill('18600000002')
  await dialog.getByLabel('手机号').press('Enter')
  await dialog.getByRole('button', {name: '选择账号'}).click()
  await expect(dialog.getByText('更换后的登录账号')).toBeVisible()
  await dialog.getByLabel('手机号').fill('18600000003')
  await expect(dialog.getByText('更换后的登录账号')).toHaveCount(0)
  await expect(dialog.getByRole('button', {name: '确认更换'})).toHaveCount(0)
  await dialog.getByLabel('手机号').fill('18600000002')
  await dialog.getByRole('button', {name: /^搜\s*索$/}).click()
  await dialog.getByRole('button', {name: '选择账号'}).click()
  await dialog.getByRole('button', {name: '确认更换'}).click()
  await expect(drawer.getByText('chenning.work', {exact: true})).toBeVisible()
  await expect(drawer.getByText(employeeNo, {exact: true})).toBeVisible()
  if (process.env.JIANSHEN_CAPTURE_V5 === '1') await page.screenshot({path: testInfo.outputPath('member-detail.png')})
  expect(changes).toEqual([{identitySub: 'idp:new', expectedAuthVersion: 7}])
  expect(searches).toEqual([
    {mobile: '18600000002', currentUserId: userId},
    {mobile: '18600000002', currentUserId: userId},
  ])

  await drawer.getByRole('link', {name: '角色绑定'}).click()
  await expect(page.getByRole('heading', {name: '陈宁的角色绑定'})).toBeVisible()
  await expect(page.getByRole('cell', {name: '系统预制'})).toBeVisible()
  await expect(page.getByRole('combobox', {name: /来源/})).toHaveCount(0)
  if (process.env.JIANSHEN_CAPTURE_V5 === '1') await page.screenshot({path: testInfo.outputPath('role-bindings.png')})
  await page.getByRole('link', {name: '返回用户目录'}).click()
  await expect(page.getByLabel('关键词')).toHaveValue(employeeNo)
  await expect(memberRow.getByRole('button', {name: /^详\s*情$/})).toBeFocused()
})

test('adds a member from an exact cellphone lookup and retries a lost result with the original number allocation', async ({page}, testInfo) => {
  await page.setViewportSize({width: 560, height: 850})
  const users = apiRoot + '/users'
  const numberRule = {prefixRule: 'YG{YY}', sequenceDigits: 6, version: 4, previewEmployeeNo: 'YG26001019', length: 10, timezone: 'UTC'}
  const created = {
    userId: '9007199254741002', identitySub: 'idp:available', username: 'zhouxinyi', realName: '周心怡',
    mobile: '+8613800139001', status: 'ACTIVE', accountStatus: 'ACTIVE', authVersion: 1,
    employeeNo: 'YG26001019', companyId: '17', companyName: '星垣科技', departmentId: '19',
    departmentName: '平台组', departmentPath: '星垣科技 / 研发中心 / 工程部 / 平台组',
    positionId: '25', positionName: '平台工程师', joinedAt: '2026-11-28', roleBindingCount: 0,
  }
  const writes: {key?: string; body: unknown}[] = []
  const previews: unknown[] = []
  let saved = false
  await openWithFixture(page, 'iam/users', ['system:user:read', 'system:user:manage'], async (route, url) => {
    if (url.pathname === users + '/personnel-options') {
      return success(route, {
        organizations: [
          {orgUnitId: '17', type: 'ORG', name: '星垣科技', parentId: null, path: '星垣科技'},
          {orgUnitId: '18', type: 'DEPT', name: '研发中心', parentId: '17', path: '星垣科技 / 研发中心'},
          {orgUnitId: '20', type: 'DEPT', name: '工程部', parentId: '18', path: '星垣科技 / 研发中心 / 工程部'},
          {orgUnitId: '19', type: 'DEPT', name: '平台组', parentId: '20', path: created.departmentPath},
          {orgUnitId: '27', type: 'ORG', name: '星垣供应链', parentId: null, path: '星垣供应链'},
          {orgUnitId: '29', type: 'DEPT', name: '平台组', parentId: '27', path: '星垣供应链 / 平台组'},
        ],
        positions: [{positionId: '25', orgUnitId: '19', name: '平台工程师'}],
      })
    }
    if (url.pathname === users + '/employee-number-rule') return success(route, numberRule)
    if (url.pathname === users + '/employee-number-rule/preview') {
      const body = route.request().postDataJSON()
      previews.push(body)
      return success(route, {...numberRule, ...body, previewEmployeeNo: '0000000000001019', length: 16})
    }
    if (url.pathname === users + '/login-account-candidates') {
      expect(route.request().postDataJSON()).toEqual({mobile: '13800139001'})
      return success(route, {candidates: [{identitySub: 'idp:available', username: 'zhouxinyi', displayName: '心怡',
        mobile: created.mobile, accountStatus: 'ACTIVE', availability: 'AVAILABLE', avatarUrl: null, employeeNo: null}]})
    }
    if (url.pathname === users && route.request().method() === 'POST') {
      writes.push({key: route.request().headers()['idempotency-key'], body: route.request().postDataJSON()})
      saved = true
      return writes.length === 1 ? deny(route, 503, 'SERVICE_UNAVAILABLE') : success(route, created)
    }
    if (url.pathname === users) return success(route, {items: saved ? [created] : [], page: 0, size: 20, total: Number(saved)})
    if (url.pathname === users + '/' + created.userId) return success(route, created)
    return deny(route, 404, 'RESOURCE_NOT_FOUND')
  })
  await page.getByRole('button', {name: '工号规则'}).click()
  const rule = page.getByRole('dialog', {name: '工号规则'})
  await expect(rule.getByText(numberRule.previewEmployeeNo)).toBeVisible()
  await rule.getByLabel('前缀规则').fill('INVALID!')
  await expect(rule.getByRole('button', {name: '保存规则'})).toBeDisabled()
  await expect(rule.getByText('前缀包含不支持的字符或日期占位符。')).toBeVisible()
  await rule.getByLabel('前缀规则').clear()
  await rule.getByLabel('流水号位数').fill('16')
  await rule.getByLabel('流水号位数').blur()
  await expect(rule.getByText('0000000000001019')).toBeVisible()
  await expect(rule.getByRole('button', {name: '保存规则'})).toBeEnabled()
  if (process.env.JIANSHEN_CAPTURE_V5 === '1') await page.screenshot({path: testInfo.outputPath('employee-number-rule.png')})
  expect(previews.at(-1)).toEqual({prefixRule: '', sequenceDigits: 16})
  await rule.getByRole('button', {name: /^取\s*消$/}).click()
  expect(writes).toHaveLength(0)

  await page.getByRole('button', {name: '新增成员'}).click()
  const dialog = page.getByRole('dialog', {name: '新增成员'})
  const mobile = dialog.getByLabel('手机号')
  await mobile.fill('13800139001')
  await mobile.press('Enter')
  await dialog.getByRole('button', {name: '选择账号'}).click()
  await expect(dialog.getByText(numberRule.previewEmployeeNo)).toBeVisible()
  await expect(dialog.getByLabel('姓名')).toBeEmpty()
  await dialog.getByLabel('姓名').fill(created.realName)
  const company = dialog.getByRole('combobox', {name: '所属公司'})
  await company.fill('科技')
  const popup = () => page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden), .ant-tree-select-dropdown:not(.ant-select-dropdown-hidden)')
  await expect(popup().getByText('星垣科技', {exact: true})).toBeVisible()
  await company.press('Escape')
  await expect(dialog).toBeVisible()
  await expect(popup()).toHaveCount(0)
  await company.fill('科技')
  await popup().getByText('星垣科技', {exact: true}).click()
  await dialog.getByRole('combobox', {name: '所属部门'}).fill('工程部 / 平台组')
  await popup().getByText(created.departmentPath, {exact: true}).click()
  await dialog.getByRole('combobox', {name: '岗位'}).fill('平台工')
  await popup().getByText(created.positionName, {exact: true}).click()
  expect(writes).toHaveLength(0)
  await dialog.getByRole('button', {name: '确认新增'}).click()
  await expect(dialog.getByText('尚未收到新增结果')).toBeVisible()
  await dialog.getByRole('button', {name: '重试原新增请求'}).click()
  const details = page.getByRole('dialog', {name: '成员详情'})
  await expect(details.getByText(created.employeeNo, {exact: true})).toBeVisible()
  expect(writes).toHaveLength(2)
  expect(writes[1]).toEqual(writes[0])
  expect(writes[0].key).toBeTruthy()
  expect(writes[0].body).toEqual({
    identitySub: 'idp:available', realName: created.realName, companyId: '17', departmentId: '19', positionId: '25',
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(560)
})
