import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'

// Os dados do banco usam nomes sem acento. Um acento no código (`.pendências`) não dá erro: só mostra sempre vazio.
it('campos lidos pelo código não têm acento', () => {
  const files = (folder: string): string[] => readdirSync(folder, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(join(folder, item.name)) : /\.tsx?$/.test(item.name) ? [join(folder, item.name)] : [])
  const found = ['../src', '../../web/src'].flatMap(root => files(resolve(import.meta.dirname, root))).flatMap(file =>
    [...readFileSync(file, 'utf8').matchAll(/[\w)\]]\??\.[\wÀ-ÿ]*[À-ÿ][\wÀ-ÿ]*/g)].map(match => file.split(/[\\/]apps[\\/]/).pop() + ': ' + match[0]))
  expect(found).toEqual([])
})
