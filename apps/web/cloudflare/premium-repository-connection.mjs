// Adapter for the shared repository; only application-owned prepared SQL is accepted.
export function durableRepositoryConnection(storage){
  return {prepare(sql){
    const rows=(...args)=>storage.sql.exec(sql,...args).toArray();
    return {all:rows,get:(...args)=>rows(...args)[0],run(...args){
      rows(...args);
      const [result]=storage.sql.exec('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid').toArray();
      return result;
    }};
  }};
}
