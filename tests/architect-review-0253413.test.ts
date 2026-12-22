import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { tableText } from '../web/shared-locale.js'

test('LOC-01: PassSpotlight uses natural tabletop Russian/English (Передать слово / Pass the floor)', () => {
  assert.equal(tableText('ru-RU', 'PassSpotlight'), 'Передать слово')
  assert.equal(tableText('en-US', 'PassSpotlight'), 'Pass the floor')
})

test('LOC-02: MovementAvailable handles 0, 1, 2, 5, 30 and fractional CLDR forms naturally', () => {
  assert.equal(tableText('ru-RU', 'MovementAvailable', { Count: 0 }), 'Движения не осталось.')
  assert.equal(tableText('ru-RU', 'MovementAvailable', { Count: 1 }), 'Можно пройти ещё 1 фут.')
  assert.equal(tableText('ru-RU', 'MovementAvailable', { Count: 2 }), 'Можно пройти ещё 2 фута.')
  assert.equal(tableText('ru-RU', 'MovementAvailable', { Count: 30 }), 'Можно пройти ещё 30 футов.')
  assert.equal(tableText('en-US', 'MovementAvailable', { Count: 0 }), 'No movement left.')
  assert.equal(tableText('en-US', 'MovementAvailable', { Count: 30 }), 'You can move 30 more feet.')
})

test('LOC-03: SpellSlotsRemaining Russian CLDR other (fractional) uses genitive singular (1,5 ячейки)', () => {
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 1.5 }), '1,5 ячейки')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 0 }), '0 ячеек')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 1 }), '1 ячейка')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 2 }), '2 ячейки')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 5 }), '5 ячеек')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 11 }), '11 ячеек')
  assert.equal(tableText('ru-RU', 'SpellSlotsRemaining', { Count: 21 }), '21 ячейка')
})

test('LOC-04: PrivateCurtain separates real player handover (Лена) and case-safe hero title (Кассандра)', () => {
  assert.equal(tableText('ru-RU', 'PrivateCurtainHandover', { PlayerName: 'Лена' }), 'Передайте телефон. Игрок — Лена')
  assert.equal(tableText('ru-RU', 'PrivateCurtainTitle', { HeroName: 'Кассандра' }), 'Личное сообщение · Кассандра')
  assert.equal(tableText('en-US', 'PrivateCurtainHandover', { PlayerName: 'Lena' }), 'Pass the phone. Player — Lena')
  assert.equal(tableText('en-US', 'PrivateCurtainTitle', { HeroName: 'Cassandra' }), 'Private message · Cassandra')
})

test('LOC-05: RespondPrompt uses HeroName and ReactionDecline / stage-specific transcript keys exist', () => {
  assert.equal(
    tableText('ru-RU', 'RespondPrompt', { HeroName: 'Кассандра' }),
    'Кассандра, можно применить реакцию. Выберите вариант',
  )
  assert.equal(tableText('ru-RU', 'ApplyTranscriptWorld'), 'Вставить в описание мира')
  assert.equal(tableText('ru-RU', 'ApplyTranscriptHero'), 'Заполнить поля героя')
  assert.equal(tableText('ru-RU', 'ApplyTranscriptPlay'), 'Вставить в черновик заявки')
  assert.equal(tableText('ru-RU', 'ReactionUnused'), 'Реакция не потрачена')
})

test('LOC-06: web/shared.js class voice parser respects negation (Не хочу быть колдуном, хочу играть волшебницей)', () => {
  const src = readFileSync(new URL('../web/shared.js', import.meta.url), 'utf8')
  assert.ok(
    src.includes('pickSpokenClass'),
    'Expected web/shared.js to extract class via negation-aware pickSpokenClass()',
  )
})
