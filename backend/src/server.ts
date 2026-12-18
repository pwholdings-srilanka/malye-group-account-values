import { createApp } from './app.js'
import { EnvConfigError, loadAppEnv } from './config/env.js'
import { sessionStore } from './services/sessionStore.js'
import { oauthStateStore } from './services/oauthStateStore.js'

const CLEANUP_INTERVAL_MS = 10 * 60 * 1000

function main(): void {
  let env
  try {
    env = loadAppEnv()
  } catch (err) {
    if (err instanceof EnvConfigError) {
      console.error(`Backend configuration error: ${err.message}`)
    } else {
      console.error('Unexpected error while loading backend configuration.')
    }
    process.exit(1)
    return
  }

  const app = createApp(env)

  const server = app.listen(env.port, () => {
    console.log(
      `consolidated-finance-report-backend listening on http://localhost:${env.port} (${env.nodeEnv})`,
    )
  })

  const cleanupTimer = setInterval(() => {
    sessionStore.cleanupExpired()
    oauthStateStore.cleanupExpired()
  }, CLEANUP_INTERVAL_MS)
  cleanupTimer.unref()

  function shutdown(signal: string): void {
    console.log(`Received ${signal}, shutting down gracefully...`)
    clearInterval(cleanupTimer)
    server.close((err) => {
      if (err) {
        console.error('Error during server shutdown:', err.message)
        process.exit(1)
      }
      process.exit(0)
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

main()
