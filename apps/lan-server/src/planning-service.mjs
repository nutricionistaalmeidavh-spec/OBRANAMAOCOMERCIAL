import domainCore from './domain-core.cjs'
import {createPlanningServiceClass} from './planning-service-core.mjs'
export const PlanningService=createPlanningServiceClass(domainCore)
