// Stand-in for @tanstack/react-start: createServerFn becomes a plain function
// that runs the input validator, then the handler. Use in a test file:
//   vi.mock('@tanstack/react-start', async () => (await import('../helpers/serverFnMock')).reactStartMock)

export const reactStartMock = {
  createServerFn: () => {
    let validate = (input: unknown) => input
    const builder = {
      inputValidator(fn: (input: unknown) => unknown) {
        validate = fn
        return builder
      },
      handler(fn: (ctx: { data: unknown }) => unknown) {
        return async (ctx?: { data?: unknown }) => fn({ data: validate(ctx?.data) })
      },
    }
    return builder
  },
}
