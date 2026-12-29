import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { translator, OPEN, CLOSE } from './translate.ts'
import { LANGUAGES, pickLang } from './languages.ts'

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

test('every language: each text keeps what the page fills in, and days and months are in that language', () => {
  const dates: Record<string, [string, string]> = {
    es: ['Lun 5 ene', '5 marzo'], pt: ['Seg 5 jan', '5 março'], fr: ['Lun 5 janv', '5 mars'],
    de: ['Mo 5 Jan', '5 März'], it: ['Lun 5 gen', '5 marzo'], nl: ['Ma 5 jan', '5 maart'],
  }
  const holes = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join()
  for (const { code } of LANGUAGES) {
    if (code === 'en') continue
    const texts: Record<string, string> = JSON.parse(fs.readFileSync(new URL(`./dict/${code}.json`, import.meta.url), 'utf8'))
    for (const [k, t] of Object.entries(texts)) { assert.ok(t.trim(), `${code}: ${k}`); assert.equal(holes(t), holes(k), `${code}: ${k}`) }
    const say = translator(texts)
    assert.deepEqual([say('Mon 5 Jan'), say('5 March')], dates[code], code)
  }
})

test('what is joined onto another text, as Today and People do', () => {
  assert.equal(es('Today · Nobody has this yet'), 'Hoy · Nadie tiene esto todavía')
  assert.equal(es('Was due Mon 28 Dec · Nobody has this yet'), 'Era para el lun 28 dic · Nadie tiene esto todavía')
  assert.equal(es('Stay request · 11 days ago · 1 more waiting'), 'Solicitud de estancia · hace 11 días · 1 más esperando')
  assert.equal(es('Arrives in 3 days · GH2 · PROTO-1. Ask them on WhatsApp or by phone').startsWith('Llega en 3 días · GH2'), true)
  assert.equal(es('Arrived Mon 28 Dec'), 'Llegó el lun 28 dic')
  assert.equal(es.known('. Hello, {0}.{1}'), '. Hola, {0}.{1}')
  assert.equal(es('Ana Lima: Fix the pump'), 'Ana Lima: Fix the pump')
})
