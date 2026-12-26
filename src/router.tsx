import { Link, createRouter, useRouter } from '@tanstack/react-router'
import type { ErrorComponentProps } from '@tanstack/react-router'

// Import the generated route tree
import { routeTree } from './routeTree.gen'

const ACTION_CLASS =
  'px-6 py-2 bg-[#8B1538] text-white rounded-lg hover:bg-[#6B0F2B] transition-colors'

function StatusPage({ message, children }: { message: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50">
      <div className="text-center max-w-md mx-auto p-6">
        <p className="text-gray-600 mb-6">{message}</p>
        {children}
      </div>
    </div>
  )
}

function DefaultError({ reset }: ErrorComponentProps) {
  const router = useRouter()

  return (
    <StatusPage message="Page failed to load.">
      <button
        type="button"
        onClick={() => {
          // invalidate re-runs loaders; reset clears the error boundary.
          void router.invalidate()
          reset()
        }}
        className={ACTION_CLASS}
      >
        Retry
      </button>
    </StatusPage>
  )
}

function DefaultNotFound() {
  return (
    <StatusPage message="Page not found.">
      <Link to="/admin" search={{ tab: undefined }} className={`inline-block ${ACTION_CLASS}`}>
        Dashboard
      </Link>
    </StatusPage>
  )
}

// Create a new router instance
export const getRouter = () => {
  const router = createRouter({
    routeTree,
    context: {},

    scrollRestoration: true,
    // Warm loader-backed routes on hover/touch for snappier navigation. The framework
    // default staleTime (30s) keeps preloaded data fresh enough without redundant fetches.
    defaultPreload: 'intent',
    defaultErrorComponent: DefaultError,
    defaultNotFoundComponent: DefaultNotFound,
  })

  return router
}
