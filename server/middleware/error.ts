import type { ErrorRequestHandler } from 'express'
import { ZodError } from 'zod'
import { AppError } from '../errors.js'

// Formato único de erro: { error: { code, message, issues? } }
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // As rotas do catálogo já marcaram a resposta como cacheável; um erro não pode ficar no CDN.
  res.set('Cache-Control', 'no-store')
  if (err instanceof ZodError) {
    res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Parâmetros inválidos.', issues: err.issues },
    })
    return
  }
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } })
    return
  }
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: { code: 'INVALID_JSON', message: 'JSON inválido.' } })
    return
  }
  if (err instanceof Error && 'type' in err && err.type === 'entity.too.large') {
    res
      .status(413)
      .json({ error: { code: 'BODY_TOO_LARGE', message: 'Dados demais numa requisição só.' } })
    return
  }
  console.error(err)
  res.status(500).json({ error: { code: 'INTERNAL', message: 'Erro interno.' } })
}
