import { describe, expect, it } from 'vitest'
import {
  advise, allowedActions, DECKS, dealerDraws, isBlackjack, newHand, newShoe, settle, total,
  type Card, type Hand, type Rank,
} from '../shared/engine'

const cards = (s: string): Card[] => [...s].map((r, i) => ({ id: i, r: r as Rank, s: 's' }))
const hand = (s: string, extra: Partial<Hand> = {}): Hand => ({ ...newHand(100), cards: cards(s), ...extra })
const settled = (h: Hand, bank: string) => (settle(h, cards(bank)), [h.outcome, h.paid])

describe('sabot', () => {
  it('contient 6 jeux complets, numérotés dans l’ordre du tirage', () => {
    const shoe = newShoe(1000)
    expect(shoe).toHaveLength(DECKS * 52)
    const count = new Map<string, number>()
    for (const c of shoe) count.set(c.r + c.s, (count.get(c.r + c.s) ?? 0) + 1)
    expect(count.size).toBe(52)
    expect([...count.values()].every((n) => n === DECKS)).toBe(true)
    expect(shoe.pop()!.id).toBe(1000)
    expect(shoe.pop()!.id).toBe(1001)
  })
  it('est mélangé uniformément (χ² sur la première carte)', () => {
    const n = 5200
    const seen = new Map<Rank, number>()
    for (let i = 0; i < n; i++) {
      const c = newShoe().pop()!
      seen.set(c.r, (seen.get(c.r) ?? 0) + 1)
    }
    const e = n / 13
    const chi2 = [...seen.values()].reduce((a, o) => a + (o - e) ** 2 / e, 0)
    expect(seen.size).toBe(13)
    expect(chi2).toBeLessThan(45) // 12 degrés de liberté, p ≈ 0,00001
  })
})

describe('totaux', () => {
  it.each([
    ['AK', 21, true], ['AA', 12, true], ['AA9', 21, true], ['A6T', 17, false], ['TT5', 25, false], ['AAAA', 14, true],
  ])('%s = %i', (s, value, soft) => expect(total(cards(s as string))).toEqual({ value, soft }))
  it('le croupier tire à 16 et reste à 17, même souple', () => {
    expect(dealerDraws(cards('T6'))).toBe(true)
    expect(dealerDraws(cards('A6'))).toBe(false)
  })
})

describe('paiements', () => {
  it('blackjack 3 pour 2, sauf si le croupier l’a aussi', () => {
    expect(settled(hand('AK'), 'T9')).toEqual(['blackjack', 250])
    expect(settled(hand('AK'), 'AT')).toEqual(['push', 100])
  })
  it('21 après séparation n’est pas un blackjack', () => {
    expect(isBlackjack(hand('AK', { split: true }))).toBe(false)
    expect(settled(hand('AK', { split: true }), 'T9')).toEqual(['win', 200])
  })
  it('21 en trois cartes perd contre un blackjack', () => expect(settled(hand('777'), 'AK')).toEqual(['lose', 0]))
  it('sauté perd même si le croupier saute', () => expect(settled(hand('TT5'), 'T6T')).toEqual(['bust', 0]))
  it('égalité rend la mise', () => expect(settled(hand('T8'), '99')).toEqual(['push', 100]))
  it('croupier sauté paie', () => expect(settled(hand('T2'), 'T6T')).toEqual(['win', 200]))
})

describe('coups permis', () => {
  it('sépare les figures différentes, dans la limite de 4 mains et des jetons', () => {
    expect(allowedActions(hand('TK'), 1, 100)).toContain('split')
    expect(allowedActions(hand('TK'), 4, 100)).not.toContain('split')
    expect(allowedActions(hand('TK'), 1, 99)).toEqual(['hit', 'stand'])
    expect(allowedActions(hand('234'), 1, 500)).toEqual(['hit', 'stand'])
  })
})

describe('conseil', () => {
  it.each([
    ['88', 'T', 'split'], ['TT', '6', 'stand'], ['A7', '9', 'hit'], ['A7', '5', 'double'], ['A7', '2', 'stand'],
    ['65', '6', 'double'], ['65', 'A', 'hit'], ['T6', 'T', 'hit'], ['T2', '4', 'stand'], ['T2', '2', 'hit'],
    ['99', '7', 'stand'], ['55', '9', 'double'], ['44', '5', 'split'], ['A2', '5', 'double'], ['A2', '4', 'hit'],
  ])('%s contre %s : %s', (h, up, move) => {
    const x = hand(h)
    expect(advise(x, up as Rank, allowedActions(x, 1, 1000))).toBe(move)
  })
})

it('la stratégie conseillée donne bien l’avantage maison attendu (≈ 0,4 %)', () => {
  let shoe = newShoe()
  let net = 0
  const rounds = 300_000
  for (let i = 0; i < rounds; i++) {
    if (shoe.length < 78) shoe = newShoe()
    const draw = () => shoe.pop()!
    const hands = [hand('')]
    const bank = [draw(), draw()]
    hands[0]!.cards = [draw(), draw()]
    if (total(bank).value !== 21)
      for (let k = 0; k < hands.length; k++) {
        const h = hands[k]!
        while (!h.done && total(h.cards).value < 21) {
          const a = advise(h, bank[0]!.r, allowedActions(h, hands.length, 1e9))
          if (a === 'stand') break
          if (a === 'split') {
            const o = hand('', { split: true })
            const ace = h.cards[0]!.r === 'A'
            o.cards = [h.cards.pop()!, draw()]
            h.cards.push(draw())
            h.split = true
            h.done = o.done = ace
            hands.push(o)
            continue
          }
          if (a === 'double') {
            h.bet *= 2
            h.done = true
          }
          h.cards.push(draw())
        }
      }
    while (dealerDraws(bank)) bank.push(draw())
    for (const h of hands) {
      settle(h, bank)
      net += h.paid - h.bet
    }
  }
  const edge = net / (rounds * 100)
  // Écart-type ≈ 1,15 / √n ≈ 0,21 % : on laisse 5 écarts-types.
  expect(edge).toBeGreaterThan(-0.0145)
  expect(edge).toBeLessThan(0.0065)
}, 30_000)
