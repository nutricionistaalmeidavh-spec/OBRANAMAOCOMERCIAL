import domainCore from './domain-core.cjs'
import { createRequire } from 'node:module'
import nfeFs from 'node:fs'
import nfePath from 'node:path'
const nfeRequire=createRequire(import.meta.url)
function trustedNfeParser(xml){const paths=[nfePath.join(import.meta.dirname,'nfe-xml.mjs'),nfePath.resolve(import.meta.dirname,'../../../packages/domain-core/nfe-xml.mjs'),nfePath.resolve(import.meta.dirname,'../../domain-core/nfe-xml.mjs')];const file=paths.find(p=>nfeFs.existsSync(p));if(!file)throw new Error('Parser fiscal não instalado. Atualize o servidor.');return nfeRequire(file).parseNfeXml(xml,nfeRequire('saxes').SaxesParser)}
import {createProcurementServiceClass} from './procurement-service-core.mjs'
export const ProcurementService=createProcurementServiceClass(domainCore,trustedNfeParser)
