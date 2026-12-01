import {useRbac3Authorization} from '@stellar-enclosure/stellar-enclosure-tianquan-jianshen-react-sdk'
import {Button, Result, Space, Spin} from 'antd'
import {type PropsWithChildren, useContext, useState} from 'react'
import {RoleActivationAttemptContext, RoleActivationPage, type ActivationAttempt} from '../role-activation/RoleActivationPage'
import {LoginPage} from './LoginPage'
import {gatewayAuth} from './gatewayAuth'
import {CurrentAuthorizationRefreshContext} from './CurrentAuthorizationProvider'

export const SessionExit = () => gatewayAuth.isEmbedded() ? null : (
  <Space wrap>
    <Button onClick={() => gatewayAuth.logout()}>退出鉴身</Button>
    <Button onClick={() => gatewayAuth.logout(true)}>退出统一身份</Button>
  </Space>
)

export const AuthenticationShell = ({children}: PropsWithChildren) => {
  const authorization = useRbac3Authorization()
  return <ActivationBoundary key={JSON.stringify([authorization.inputBindingKey, authorization.requestEpoch])}>
    {children}
  </ActivationBoundary>
}

const ActivationBoundary = ({children}: PropsWithChildren) => {
  const [attempt, setAttempt] = useState<ActivationAttempt | null>(null)
  return <RoleActivationAttemptContext.Provider value={{attempt, setAttempt}}>
    <AuthorizedContent>{children}</AuthorizedContent>
  </RoleActivationAttemptContext.Provider>
}

const AuthorizedContent = ({children}: PropsWithChildren) => {
  const authorization = useRbac3Authorization()
  const refreshAuthorization = useContext(CurrentAuthorizationRefreshContext) ?? authorization.retry
  const attempt = useContext(RoleActivationAttemptContext)?.attempt
  if (['UNINITIALIZED', 'LOADING_ABOUT'].includes(authorization.status)) {
    return <main className="tianquan-jianshen-centered">
      <Spin size="large" description="正在加载授权上下文"/>
    </main>
  }
  if (authorization.status === 'AUTHENTICATION_REQUIRED') return gatewayAuth.isEmbedded()
    ? <Result status="warning" title="当前登录已失效" subTitle="请返回门户重新登录。" />
    : <LoginPage onAuthorized={authorization.retry} />
  if (['ACTIVATION_REQUIRED', 'REPLACING_ACTIVE_ROLES'].includes(authorization.status)
    || (attempt && ['ERROR_RETRYABLE', 'FORBIDDEN_NO_ROUTE'].includes(authorization.status))) {
    return <main className="tianquan-jianshen-activation-page">
      <RoleActivationPage/>
      <Space style={{marginTop: 16}}><SessionExit /></Space>
    </main>
  }
  if (authorization.status === 'FORBIDDEN_NO_ROUTE') {
    return <Result status="403" title="没有可访问页面" subTitle={authorization.errorCode} extra={<SessionExit />} />
  }
  if (authorization.status === 'ERROR_RETRYABLE') {
    const expired = authorization.errorCode === 'PERMISSION_SNAPSHOT_EXPIRED'
    return <Result status="warning" title={expired ? '权限已过期' : '授权状态暂不可用'}
      subTitle={expired ? '点击刷新权限后继续使用。' : authorization.errorCode}
      extra={<Button onClick={() => void refreshAuthorization()}>刷新权限</Button>} />
  }
  if (authorization.status === 'ERROR_FATAL') {
    return <Result status="error" title="授权状态无法恢复" subTitle={authorization.errorCode} extra={<SessionExit />} />
  }
  return <>{children}</>
}
