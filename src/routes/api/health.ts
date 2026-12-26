import { createFileRoute } from '@tanstack/react-router'
import { createServerAdminClient } from '../../lib/supabase'

// Public on purpose (uptime checks). The response carries a status word only.
function reply(status: 'ok' | 'error') {
  return Response.json(
    { status },
    { status: status === 'ok' ? 200 : 503, headers: { 'cache-control': 'no-store' } },
  )
}

export const Route = createFileRoute('/api/health')({
  server: {
    handlers: {
      GET: async () => {
        try {
          const { error } = await createServerAdminClient().from('satellites').select('id').limit(1)
          if (error) throw new Error(error.message)
          return reply('ok')
        } catch (error) {
          console.error('Health check failed:', error instanceof Error ? error.message : error)
          return reply('error')
        }
      },
    },
  },
})
