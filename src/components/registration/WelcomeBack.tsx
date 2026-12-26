interface WelcomeBackProps {
  firstName: string
  submitting: boolean
  onCheckIn: () => void
  onForget: () => void
}

/** The one-tap check-in for a remembered phone. */
export function WelcomeBack({ firstName, submitting, onCheckIn, onForget }: WelcomeBackProps) {
  return (
    <div className="space-y-4 text-center">
      <p className="text-lg font-semibold text-gray-900">Welcome back, {firstName}.</p>
      <button
        type="button"
        onClick={onCheckIn}
        disabled={submitting}
        className="w-full py-4 bg-[#8B1538] hover:bg-[#6B0F2B] disabled:opacity-60 text-white rounded-xl font-semibold text-lg transition-colors"
      >
        {submitting ? 'Checking in…' : 'Check in'}
      </button>
      <button type="button" onClick={onForget} className="py-2 text-sm font-medium text-[#8B1538] underline">
        Not {firstName}
      </button>
    </div>
  )
}
