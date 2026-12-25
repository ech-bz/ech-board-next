import { describeError, type ErrorDetail, type Failure } from '../model/errors'
import { translate, useI18n, type Lang } from './i18n'
import { ru, type MessageKey } from './i18n/ru'

function localized(key: string, lang: Lang, params?: ErrorDetail['params']): string | undefined {
  return Object.hasOwn(ru, key) ? translate(key as MessageKey, params, lang) : undefined
}

export function errorMessage(error: Failure, lang: Lang): string {
  if (typeof error === 'string') return error
  if (error.code === 'Relay.Verification') {
    const { reason, stage } = error.params
    const message = localized(`relay.accessError.${reason}`, lang) ?? translate('relay.accessError.failed', undefined, lang)
    if (reason === 'script') return `${message}.`
    const step = localized(`relay.accessStage.${stage}`, lang)
    return step ? translate('relay.accessError.atStage', { reason: message, stage: step }, lang) : `${message}.`
  }
  return localized(`error.${error.code}`, lang, error.params) ?? error.code
}

export function useErrors() {
  const { lang } = useI18n()
  const message = (error: Failure) => errorMessage(error, lang())
  const reportError = (error: unknown): void => {
    window.alert(message(describeError(error)))
  }

  return { errorMessage: message, reportError }
}
