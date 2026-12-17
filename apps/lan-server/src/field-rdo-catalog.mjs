import domainCore from './domain-core.cjs'
import {createFieldRdoCatalogClass} from './field-rdo-catalog-core.mjs'
export {materialIdentity} from './field-rdo-catalog-core.mjs'
export const FieldRdoCatalog=createFieldRdoCatalogClass(domainCore)
