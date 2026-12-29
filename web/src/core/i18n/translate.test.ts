import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { translator, OPEN, CLOSE } from './translate.ts'
import { pickLang } from './languages.ts'

const dict = JSON.parse(fs.readFileSync(new URL('./dict/es.json', import.meta.url), 'utf8'))
const es = translator(dict)

test('a text, whatever its quotes and spaces', () => {
  assert.equal(es('Save'), 'Guardar')
  assert.equal(es('  Save '), '  Guardar ')
  assert.equal(es('That didn’t work. Try again.'), es("That didn't work. Try again."))
})

test('what the page fills in keeps its place', () => {
  assert.equal(es('Take Ana off this'), 'Take Ana off this')
  assert.equal(es('Leave Ana at the gate'), 'Leave Ana at the gate')
  assert.equal(es('3 tasks'), '3 tareas')
})

test('a short sentence that comes in pieces, with a name in it', () => {
  assert.equal(es.known('Message {0}…'), 'Escribir a {0}…')
  assert.equal(es.known('Not a sentence {0}'), undefined)
})

test('dates', () => {
  assert.equal(es('Mon 5 Jan'), 'Lun 5 ene')
  assert.equal(es('Monday'), 'Lunes')
  assert.equal(es('Leaves Mon 5 Jan'), 'Se va el lun 5 ene')
})

test('names and what people wrote stay as they are', () => {
  for (const s of ['Ana Lima', 'Fix the pump by the river', 'We talked about the garden and Save the bees', '12:30']) assert.equal(es(s), s)
})

test('an element inside a sentence is kept', () => {
  const link = `${OPEN}1${CLOSE}`
  assert.ok(es(`Read more in ${link}.`).includes(link))
})

test('every translation has the same holes as the English', () => {
  const holes = (s: string) => (s.match(/\{\d+\}/g) ?? []).sort().join()
  for (const [k, v] of Object.entries(dict as Record<string, string>)) assert.equal(holes(v), holes(k), k)
})

test('the chosen language, else the browser’s first one we have, else English', () => {
  assert.equal(pickLang('en', 'es'), 'en')
  assert.equal(pickLang(null, 'xx,es-CR;q=0.9,en;q=0.8'), 'es')
  assert.equal(pickLang(undefined, 'en-US,es;q=0.5'), 'en')
  assert.equal(pickLang('zz', null), 'en')
})

test('Next still keeps the request where current.ts reads it', async () => {
  const m = await import('next/dist/server/app-render/work-unit-async-storage.external.js')
  assert.equal(typeof (m.default ?? m).workUnitAsyncStorage.getStore, 'function')
})
