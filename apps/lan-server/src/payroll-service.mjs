import domainCore from './domain-core.cjs'
import {createPayrollServiceClass} from './payroll-service-core.mjs'
export const PayrollService=createPayrollServiceClass(domainCore)
