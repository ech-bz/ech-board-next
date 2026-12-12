import { RequestError } from '../../../model/errors'
import { convertError } from '../../convert/errors'
import { DomainErrorSchema } from './protocol/errors'
import type { RelayResponse } from './transport'

export function responseError(response: RelayResponse): Error {
  const contentType = response.contentType?.split(';')[0].trim()
  if (contentType !== 'application/octet-stream') {
    return new RequestError({ code: 'Server.Http', params: { status: response.status, message: response.statusText } })
  }
  try {
    return new RequestError(convertError(DomainErrorSchema.parse(response.bytes)))
  } catch {
    return new RequestError({ code: 'InvalidErrorResponse', params: {} })
  }
}
