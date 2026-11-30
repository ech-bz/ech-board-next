import { ArgumentSchemas } from './arguments'
import { parseServerContext, parseUserRequests, type Tx } from './entities'

function decode(parse: ((bytes: Uint8Array) => unknown) | undefined, bytes: Uint8Array): unknown {
  if (!parse) return bytes
  try {
    return parse(bytes)
  } catch (error) {
    return { bytes, decode_error: error instanceof Error ? error.message : String(error) }
  }
}

export function describeTransaction(tx: Tx): unknown {
  const call = tx.user.call
  const native = call.program.$kind === 'Native'
  return {
    user: {
      ...tx.user,
      ctx: decode(native ? undefined : parseUserRequests, tx.user.ctx),
      call: {
        ...call,
        args: decode(!native && Object.hasOwn(ArgumentSchemas, call.function) ? (bytes) => ArgumentSchemas[call.function].parse(bytes) : undefined, call.args),
      },
    },
    server: { ...tx.server, ctx: decode(parseServerContext, tx.server.ctx) },
  }
}
