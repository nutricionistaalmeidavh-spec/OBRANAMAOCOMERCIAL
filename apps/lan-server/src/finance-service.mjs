import domainCore from './domain-core.cjs'
import {createFinanceServiceClass} from './finance-service-core.mjs'
export const FinanceService=createFinanceServiceClass(domainCore)
