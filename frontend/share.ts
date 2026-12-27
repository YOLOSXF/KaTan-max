// One invite-link implementation shared by GameHeader, window.katanGame.copyLink
// and the lobby RoomView. Spectator rooms keep the &watch=1 flag; a missing or
// rejecting clipboard falls back to the prompt with the same URL.
import { room } from './state/game'

export function inviteUrl(origin: string, code: string, watching: boolean): string {
  return origin + '/?room=' + code + (watching ? '&watch=1' : '')
}

export interface InviteEnvironment {
  origin: string
  code: string
  watching: boolean
  clipboard?: { writeText(text: string): Promise<void> } | null
  prompt(message: string, url: string): void
  toast(message: string, ok?: boolean): void
}

export async function copyInviteLink(env: InviteEnvironment): Promise<void> {
  const url = inviteUrl(env.origin, env.code, env.watching)
  const fallback = () => env.prompt('复制链接发给朋友：', url)
  if (!env.clipboard?.writeText) { fallback(); return }
  try {
    await env.clipboard.writeText(url)
    env.toast('邀请链接已复制', true)
  } catch {
    fallback()
  }
}

/** Browser adapter reading the live reactive room; used by the bridge and header. */
export function copyCurrentInviteLink() {
  const current = room.value
  return copyInviteLink({
    origin: location.origin,
    code: current?.code ?? '',
    watching: current?.viewerKind === 'spectator' || current?.mode === 'ai-only',
    clipboard: navigator.clipboard,
    prompt: (message, url) => { window.prompt(message, url) },
    toast: message => window.katanPresentation.toast(message),
  })
}
