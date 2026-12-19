import {copyFile,mkdir} from 'node:fs/promises'
import {dirname,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..')
const destination=resolve(root,'public/rh-ocr')
await mkdir(destination,{recursive:true})
const assets=[
  ['node_modules/tesseract.js/dist/worker.min.js','worker.min.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm.js','tesseract-core-simd-lstm.wasm.js'],
  ['node_modules/tesseract.js-core/tesseract-core-simd-lstm.wasm','tesseract-core-simd-lstm.wasm'],
  ['node_modules/@tesseract.js-data/por/4.0.0_best_int/por.traineddata.gz','por.traineddata.gz'],
]
for(const [source,name] of assets)await copyFile(resolve(root,source),resolve(destination,name))
