import { computed, reactive, watch } from 'vue'
import { submitGameAction } from '../bridge/actions'
import type { GameSnapshot, Resource, Resources, TradeOffer } from '../types/game'
import { dialogState, requiredForced, topKind } from './dialogs'
import { snapshot } from './game'
import { availability } from './actionAvailability'

import { resourceNames, resources } from './resources'
export { resourceNames, resources } from './resources'
export const bankSize = 29
type Side = 'give' | 'want'
export type TradeAction = 'bankTrade' | 'offerTrade'

interface TradeDraft {
  give: Resources
  want: Resources
  bankGive: Resource
  bankWant: Resource
  targets: number[]
}

function emptyBundle(): Resources { return { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 } }
function total(bundle: Resources) { return resources.reduce((sum, r) => sum + bundle[r], 0) }
function valid(bundle: Resources) {
  return resources.every(r => Number.isInteger(bundle[r]) && bundle[r] >= 0 && bundle[r] <= bankSize)
}
function otherSeats() {
  const state = snapshot.value
  return state?.players.flatMap((player, seat) => seat === state.viewer ? [] : [{ player, seat }]) ?? []
}

function offerReason({ give, want }: TradeDraft, held: Resources, targets: number[]): string {
  if (snapshot.value?.offer) return '请先等待或取消当前交易提案'
  if (!valid(give) || !valid(want)) return '请选择有效的资源数量'
  if (!total(give)) return '请先选择要给出的资源'
  if (!total(want)) return '请先选择想要的资源'
  if (resources.every(r => give[r] === want[r])) return '给出和想要的资源不能完全相同'
  const missing = resources.filter(r => give[r] > held[r])
  if (missing.length) return '资源不足：还缺 ' + missing.map(r => `${resourceNames[r]} ${give[r] - held[r]} 张`).join('、')
  return targets.length ? '' : '请至少选择一位交易对象'
}

// One instance per explicit open. Keep only choices in the draft. Inventory,
// port rates, player names and availability always follow the raw projection.
export function createTrade() {
  const gameId = snapshot.value?.id
  const viewer = snapshot.value?.viewer
  const draft = reactive<TradeDraft>({
    give: emptyBundle(), want: emptyBundle(), bankGive: 'wood', bankWant: 'brick',
    targets: otherSeats().map(({ seat }) => seat),
  })

  function evaluate() {
    const state = snapshot.value
    const player = state?.players[state.viewer]
    const held = player?.res ?? emptyBundle()
    const bank = state?.bank ?? emptyBundle()
    const seats = otherSeats()
    const targets = seats.map(({ seat }) => seat).filter(seat => draft.targets.includes(seat))
    const { bankGive: give, bankWant: want } = draft
    const rate = player?.ports?.[give] ?? 4
    const gate = availability(state, 'trade')
    const blocked = (gate.enabled ? '' : gate.reason) ||
      (state?.id !== gameId || state?.viewer !== viewer ? '请重新打开发起交易' : '')
    const bankReason = blocked || (give === want ? '请选择两种不同的资源'
      : held[give] < rate ? `资源不足：需要 ${rate} 张${resourceNames[give]}，当前只有 ${held[give]} 张`
      : !bank[want] ? `银行已没有${resourceNames[want]}` : '')
    const bankPreview = give === want ? '请选择两种不同的资源'
      : `成交后：${resourceNames[give]}剩 ${Math.max(0, held[give] - rate)} 张，${resourceNames[want]}共 ${held[want] + 1} 张 · 银行${resourceNames[want]}余 ${Math.max(0, bank[want] - 1)} 张`
    return {
      held, bank, rate, seats, targets, bankReason, bankPreview,
      offerReason: blocked || offerReason(draft, held, targets),
      offerPreview: `本次给出 ${total(draft.give)} 张，换回 ${total(draft.want)} 张 · 对方各类手牌保密，以实际回复为准`,
    }
  }

  function step(side: Side, resource: Resource, delta: -1 | 1): string {
    const next = draft[side][resource] + delta
    if (next < 0) return '数量已经为 0'
    const state = snapshot.value
    // A hand may have shrunk by several cards. Always allow a step back down.
    if (delta > 0 && side === 'give' && next > (state?.players[state.viewer]?.res?.[resource] ?? 0)) {
      return '持有的这类资源已全部选中'
    }
    if (next > bankSize) return `每种资源最多 ${bankSize} 张`
    draft[side][resource] = next
    return ''
  }

  // Read again at click time, even before the next Vue render. A blank reason
  // means we attempted the gate, including a pending/failed send, not a deal.
  function submit(type: TradeAction): string {
    const latest = evaluate()
    const reason = type === 'bankTrade' ? latest.bankReason : latest.offerReason
    if (reason) return reason
    if (type === 'bankTrade') submitGameAction({ type, give: draft.bankGive, want: draft.bankWant })
    else submitGameAction({ type, give: { ...draft.give }, want: { ...draft.want }, targets: latest.targets })
    return ''
  }

  return { draft, view: computed(evaluate), step, submit }
}

// The protocol has no proposal ID. Responses and available cards can change
// while this same recipe is on screen. Only an outcome has a timestamp.
function offerSignature(id: string, offer: TradeOffer) {
  const counts = (bundle: Resources) => resources.map(r => bundle?.[r] || 0).join(',')
  return `${id}|${offer.from}|${counts(offer.give)}|${counts(offer.want)}`
}
const memory = reactive({
  game: '', viewer: -1, active: '', collapsed: '', dismissedAt: 0,
})

function participant(state: GameSnapshot, offer: TradeOffer) {
  return state.viewer >= 0 && (state.viewer === offer.from || offer.targets.includes(state.viewer))
}

export function observeOffers() {
  // A proposal and its result may both arrive before the next DOM update,
  // including while a higher dialog owns focus. Observe every publication.
  return watch(snapshot, state => {
    if (!state || state.id !== memory.game || state.viewer !== memory.viewer) {
      memory.game = state?.id ?? ''
      memory.viewer = state?.viewer ?? -1
      memory.active = memory.collapsed = ''
      memory.dismissedAt = 0
    }
    if (!state) return
    const { offer, lastOffer } = state
    if (offer) {
      memory.active = participant(state, offer) ? offerSignature(state.id, offer) : ''
      if (memory.active !== memory.collapsed) memory.collapsed = ''
    } else {
      memory.collapsed = ''
      if (!lastOffer || lastOffer.at === memory.dismissedAt || memory.active !== offerSignature(state.id, lastOffer)) {
        memory.active = ''
      }
    }
  }, { immediate: true, flush: 'sync' })
}

type OfferKind = 'incoming' | 'outgoing' | 'accepted' | 'rejected'
type Outcome = NonNullable<GameSnapshot['lastOffer']>
const titles: Record<OfferKind, string> = {
  incoming: '收到交易提案', outgoing: '等待交易回复', accepted: '交易已成交', rejected: '交易未达成',
}
function responses(state: GameSnapshot, offer: TradeOffer, kind: OfferKind, acceptedBy: Outcome['acceptedBy']) {
  const chips: { seat: number; name: string; color: string; kind: 'waiting' | 'accepted' | 'rejected'; label: string }[] = []
  function add(seat: number, kind: typeof chips[number]['kind'], label: string) {
    const player = state.players[seat]
    if (player) chips.push({ seat, name: player.name, color: player.color, kind, label })
  }
  if (kind === 'incoming') return chips
  if (kind === 'outgoing') for (const seat of offer.targets) add(seat, 'waiting', '等待')
  if (acceptedBy != null) add(acceptedBy, 'accepted', '已接受')
  for (const seat of offer.rejected) if (seat !== acceptedBy) add(seat, 'rejected', '已拒绝')
  if (kind !== 'outgoing') for (const seat of offer.targets) add(seat, 'waiting', '未回应')
  return chips
}

function acceptanceReason(state: GameSnapshot, want: Resources, held: Resources) {
  if (state.eventPending) return '请先完成弃牌、移动强盗或抢牌'
  const missing = resources.filter(r => want[r] > held[r])
  return missing.length ? '资源不足：还缺 ' + missing.map(r => `${resourceNames[r]} ${want[r] - held[r]} 张`).join('、') : ''
}

// Server-mandated forced tasks (including a collapsed steal) and settlement
// outrank the proposal: the overlay and bar stay suppressed behind them.
function suppressed() { return requiredForced(snapshot.value) !== null || dialogState.settlementOpen }
// An ordinary dialog is rendered above the proposal overlay. The offer stays
// visible behind #modal (legacy semantics), but its commands must not fire.
function actionBlocked() { return topKind() !== null || suppressed() }

export const offerView = computed(() => {
  const state = snapshot.value
  if (!state || state.phase === 'over' || suppressed()) return null
  const { viewer, offer, lastOffer, players } = state
  const held = players[viewer]?.res
  const proposal = offer ?? lastOffer
  if (!proposal || !held || viewer < 0) return null
  const signature = offerSignature(state.id, proposal)
  const outgoing = proposal.from === viewer
  const acceptedBy = offer ? null : lastOffer?.acceptedBy ?? null
  let kind: OfferKind
  if (offer) {
    if (!participant(state, offer)) return null
    kind = outgoing ? 'outgoing' : 'incoming'
  } else {
    if (!lastOffer || lastOffer.at === memory.dismissedAt || signature !== memory.active ||
      (!outgoing && acceptedBy !== viewer)) return null
    kind = acceptedBy == null ? 'rejected' : 'accepted'
  }
  const subtitle = kind === 'incoming' ? `${proposal.fromName} 向你发起资源交易`
    : kind === 'outgoing' ? '你向其他玩家发起资源交易'
    : acceptedBy == null ? '所有受邀玩家均已拒绝'
    : acceptedBy === viewer ? `你接受了 ${proposal.fromName} 的交易` : `${players[acceptedBy]?.name || '对方'} 接受了交易`
  return {
    viewer, kind, signature, collapsed: !!offer && memory.collapsed === signature,
    title: titles[kind], subtitle, held, fromName: proposal.fromName, fromColor: proposal.fromColor,
    receive: outgoing ? proposal.want : proposal.give, pay: outgoing ? proposal.give : proposal.want,
    waiting: proposal.targets.length, responses: responses(state, proposal, kind, acceptedBy),
    acceptReason: kind === 'incoming' ? acceptanceReason(state, proposal.want, held) : '',
  }
})

export function dismissOffer() {
  const view = offerView.value
  if (!view) return
  if (snapshot.value?.offer) memory.collapsed = view.signature
  else if (snapshot.value?.lastOffer) {
    memory.dismissedAt = snapshot.value.lastOffer.at
    memory.active = ''
  }
}
export function reopenOffer() { memory.collapsed = '' }

export type OfferAction = 'cancelOffer' | 'rejectOffer' | 'acceptOffer'
// The button captures the rendered recipe and viewer. Re-read the canonical
// projection at activation, even if Vue has not patched a pending change yet.
export function submitOffer(type: OfferAction, shown: NonNullable<typeof offerView.value>): string {
  const state = snapshot.value
  const offer = state?.offer
  if (!state || !offer || !state.players[state.viewer] || actionBlocked() || state.phase === 'over' || state.winner != null ||
    state.viewer !== shown.viewer || offerSignature(state.id, offer) !== shown.signature) return ''
  if (type === 'cancelOffer') {
    if (shown.kind !== 'outgoing' || offer.from !== state.viewer) return ''
  } else {
    if (shown.kind !== 'incoming' || offer.from === state.viewer || !offer.targets.includes(state.viewer)) return ''
    if (type === 'acceptOffer') {
      const held = state.players[state.viewer]?.res
      if (!held || state.phase !== 'play') return ''
      const reason = acceptanceReason(state, offer.want, held)
      if (reason) return reason
    }
  }
  submitGameAction({ type })
  return ''
}
