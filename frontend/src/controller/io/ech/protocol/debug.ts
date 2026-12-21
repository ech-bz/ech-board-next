import { ArgumentSchemas } from './arguments'
import { BoardKeySchema, ForumKeySchema, PostKeySchema, parseServerContext, parseUserRequests, postCreationFunctions, type TransactionWithResult, type Tx } from './entities'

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
    ...tx,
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

export function describeTransactionResult({ tx, result }: TransactionWithResult): unknown {
  const { function: name, program } = tx.user.call
  if (program.$kind !== 'Native') {
    if (postCreationFunctions.has(name)) return decode((bytes) => PostKeySchema.parse(bytes), result)
    if (name === 'board.create') return decode((bytes) => BoardKeySchema.parse(bytes), result)
    if (name === 'forum.create') return decode((bytes) => ForumKeySchema.parse(bytes), result)
  }
  return result.length ? result : '()'
}
