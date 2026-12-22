import domainCore from './domain-core.cjs'
import {FieldRdoCatalog} from './field-rdo-catalog.mjs'
import {createRdoMaterialConsumptionClass} from './rdo-material-consumption-core.mjs'
export const RdoMaterialConsumption=createRdoMaterialConsumptionClass(domainCore,FieldRdoCatalog)
