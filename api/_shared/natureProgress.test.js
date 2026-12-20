import { expect, it } from 'vitest'
import { natureProgress } from './natureScanDecision.js'

const name = '{"status":"identified","reason":"","category":"animal","rank":"species","name":"Robin"'
const species = name + ',"latin":"Erithacus rubecula"'

it('emits completed fields only and retains the species during split tokens', () => {
  expect(natureProgress(name.slice(0, -1))).toBeNull()
  expect(natureProgress(name)).toEqual({ previewName: 'Robin' })
  expect(natureProgress(species).preview.latin).toBe('Erithacus rubecula')
  const description = species + ',"about":"A garden bird.","facts":{"habitat":"Forests"'
  expect(natureProgress(description.slice(0, -1)).preview.facts).toEqual({})
  expect(natureProgress(description).preview.facts.habitat).toBe('Forests')
  expect(natureProgress(description).preview.detail).toBe('A garden bird.')
})

it.each(['blocked', 'uncertain', 'flag'])('hides %s results', (status) => {
  expect(natureProgress(species.replace('identified', status))).toBeNull()
})
it('suppresses group, malformed and excluded previews', () => {
  expect(natureProgress(name.replace('species', 'group'))).toBeNull()
  expect(natureProgress(species.replace('Erithacus rubecula', 'unknown'))).toBeNull()
  expect(natureProgress(name.replace('reason":""', 'reason":"human"'))).toBeNull()
})
