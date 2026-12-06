import '@cloudflare/vitest-plugin/types'
import type { Env as WorkerEnv } from '../env'

declare global {
  namespace Cloudflare {
    interface Env extends WorkerEnv {
      TEST_SCHEMA_SQL: string
    }
  }
}
