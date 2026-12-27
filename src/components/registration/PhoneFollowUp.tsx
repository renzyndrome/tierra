interface PhoneFollowUpProps {
  /** A registration from this phone already waits for review. */
  pending: boolean
  onSetUp: () => void
  onDismiss: () => void
}

/** Shown under a check-in confirmation: the setup offer or the review status. */
export function PhoneFollowUp({ pending, onSetUp, onDismiss }: PhoneFollowUpProps) {
  if (pending) {
    return <p className="mt-6 text-center text-sm font-medium text-white/80">Registration under review.</p>
  }
  return (
    <div className="mt-6 rounded-2xl bg-white p-5 text-center shadow-2xl">
      <h3 className="text-base font-bold text-gray-900">Quest Laguna account</h3>
      <p className="mt-1 text-sm text-gray-600">One-time registration. No typing on the next scan.</p>
      <div className="mt-4 flex flex-col gap-2">
        <button
          type="button"
          onClick={onSetUp}
          className="w-full rounded-xl bg-[#8B1538] py-3 font-semibold text-white hover:bg-[#6B0F2B]"
        >
          Register
        </button>
        <button type="button" onClick={onDismiss} className="w-full py-3 text-sm font-medium text-gray-600">
          Not now
        </button>
      </div>
    </div>
  )
}
