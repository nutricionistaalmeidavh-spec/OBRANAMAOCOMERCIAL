import type { SQLitePort } from '../../../packages/domain-core/sqlite-port.mjs';
export function initializeOperationalSchema(port:SQLitePort):{version:number;hash:string};
export function operationalSchemaInfo():{version:number;hash:string;tableCount:number};
