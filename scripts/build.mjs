import {resolve} from 'node:path'
import {rm} from 'node:fs/promises'
import {build as viteBuild, loadEnv} from 'vite'
import {validateDeploymentConfig, verifyDeploymentArtifact} from './deployment-config.mjs'

const release = process.argv.includes('--release') || process.env.JIANSHEN_RELEASE_BUILD === 'true'
delete process.env.JIANSHEN_DEPLOYMENT_CONFIG
const clearSuccessEvidence = async () => {
  await rm(resolve('dist/deployment-config.json'), {force: true})
}
if (release) {
  await clearSuccessEvidence()
  const environment = {...loadEnv('production', process.cwd(), 'VITE_'), ...process.env}
  const deployment = validateDeploymentConfig(environment)
  const {createPublicOAuthClient} = await import('@stellar-enclosure/stellar-enclosure-web-shared')
  createPublicOAuthClient({registrations: deployment.oauth.registrations, activeResource: deployment.oauth.activeResource})
  Object.assign(process.env, environment, {JIANSHEN_DEPLOYMENT_CONFIG: JSON.stringify(deployment)})
}

try {
  await viteBuild()
  if (release) await verifyDeploymentArtifact(resolve('dist'))
} catch (error) {
  await clearSuccessEvidence()
  throw error
}
