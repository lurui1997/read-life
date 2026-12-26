export const DEFAULT_GUEST_ACCOUNT = '路言七'

export type AppConfig = {
  authRequired: boolean
  sessionSecret: string
  wereadSecret: string | null
  cookieSecure: boolean
  guestAccount: string
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const authRequired = env.LOCAL_AUTH === 'on'
  const sessionSecret = env.SESSION_SECRET ?? (authRequired ? '' : 'local-dev-session')
  if (authRequired && !sessionSecret) throw new Error('LOCAL_AUTH=on 时必须设置 SESSION_SECRET')
  if (authRequired && !env.WEREAD_SECRET) throw new Error('LOCAL_AUTH=on 时必须设置 WEREAD_SECRET')
  const guestAccount = env.GUEST_ACCOUNT === undefined ? DEFAULT_GUEST_ACCOUNT : env.GUEST_ACCOUNT.trim()
  return {
    authRequired,
    sessionSecret,
    wereadSecret: env.WEREAD_SECRET ?? null,
    cookieSecure: env.COOKIE_SECURE === 'on',
    guestAccount,
  }
}
