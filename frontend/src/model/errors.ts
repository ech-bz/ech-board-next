export interface ErrorDetail {
  code: string
  params: Record<string, string | number>
}

export type Failure = string | ErrorDetail

export class RequestError extends Error {
  constructor(readonly detail: ErrorDetail, options?: ErrorOptions) {
    super(detail.code, options)
    this.name = 'RequestError'
  }
}

export function describeError(error: unknown): Failure {
  if (error instanceof RequestError) return error.detail
  return error instanceof Error ? error.message : String(error)
}
