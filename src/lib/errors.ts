import { toast } from 'sonner'

/** `onError` das mutations: mostra a mensagem do servidor num aviso. */
export const toastError = (e: unknown) =>
  toast.error(e instanceof Error ? e.message : 'Algo deu errado.')
