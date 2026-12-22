import test from 'node:test'
import assert from 'node:assert/strict'
import { createGame } from '../src/game.ts'
import { initPilot } from '../src/progression.ts'
import { makeScene, createActor } from '../src/table-scene.ts'
import { prepareDevice, combatProposal } from '../src/shared-device.ts'
import { beginPartyCombat } from '../src/party-combat.ts'
import { buildWorldRoster } from '../src/world-roster.ts'
import type { Config } from '../src/contract.ts'

function baseConfig(overrides: Partial<Config> = {}): Config {
  const draft: Config = {
    heroName: 'Лира',
    archetype: 'SUPPORT',
    classId: 'bard',
    speciesId: 'human',
    backgroundId: 'wayfarer',
    locale: 'ru-RU',
    setting: 'fantasy',
    worldPrompt: 'Затопленный док железного порта',
    tone: 'dramatic',
    lines: '',
    veils: '',
    strictDnd2024: true,
    ...overrides,
  }
  draft.worldRoster = buildWorldRoster(draft, 'audit-world')
  return draft
}

test('A3-P0-01: strictDnd2024 Bard L1 must not inherit SUPPORT archetype AC 17', () => {
  const g = initPilot(createGame(baseConfig()))
  assert.equal(g.config.classId, 'bard')
  assert.equal(g.hero.level, 1)
  assert.ok(
    g.hero.ac <= 14,
    `Expected Bard L1 strict AC <= 14 (Light Armor + DEX), got hardcoded archetype AC=${g.hero.ac}`,
  )
})

test('A3-P0-02: shared-device combatProposal parses natural Russian attack and end-turn voice intents', () => {
  const cfg = baseConfig({ classId: 'cleric', heroName: 'Кассандра' })
  const scene = makeScene(cfg, 1, true)
  prepareDevice(scene, 2)
  const p1 = 'p1'
  const p2 = 'p2'
  scene.actors[p1] = createActor(scene, {
    heroName: 'Торин',
    classId: 'fighter',
    speciesId: 'dwarf',
    backgroundId: 'soldier',
    playerRealName: 'Илья',
  })
  scene.actors[p2] = createActor(scene, {
    heroName: 'Кассандра',
    classId: 'cleric',
    speciesId: 'human',
    backgroundId: 'acolyte',
    playerRealName: 'Анна',
  })
  scene.phase = 'combat'
  let idx = 0
  const rolls = [20, 18, 1, 1, 10, 10]
  scene.combat = beginPartyCombat(scene.actors, () => rolls[idx++] ?? 10)
  scene.floor = scene.combat.state.initiative[scene.combat.state.activeIndex].actorId

  const attackProposal = combatProposal(scene, scene.floor, 'Атакую дозорного')
  assert.ok(
    'action' in attackProposal && attackProposal.action === 'attack:npc-guard',
    `Expected attack voice intent to resolve to attack:npc-guard, got: ${JSON.stringify(attackProposal)}`,
  )
  const endProposal = combatProposal(scene, scene.floor, 'Завершаю ход')
  assert.ok(
    'action' in endProposal && endProposal.action === 'end-turn',
    `Expected end-turn voice intent to resolve to end-turn, got: ${JSON.stringify(endProposal)}`,
  )
})
