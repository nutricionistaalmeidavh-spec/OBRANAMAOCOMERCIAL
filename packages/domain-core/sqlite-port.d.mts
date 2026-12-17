export interface SQLitePort {
 rows(sql:string,...args:(string|number|null)[]):Record<string,any>[];
 run(sql:string,...args:(string|number|null)[]):void;
 transaction<T>(callback:()=>T):T;
}
export function nodeSqlitePort(db:unknown):SQLitePort;
export function durableSqlitePort(storage:unknown):SQLitePort;
export function initializeTenant(port:SQLitePort,companyId:string):{companyId:string;schemaVersion:number};
