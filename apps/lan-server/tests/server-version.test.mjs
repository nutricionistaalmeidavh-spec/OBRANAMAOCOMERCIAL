import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { LAN_SERVER_VERSION } from '../src/server.mjs'

test('versão informada pelo servidor é a mesma do instalador', () => {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(LAN_SERVER_VERSION, version)
})
