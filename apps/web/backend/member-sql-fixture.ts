// Run membership batches against SQLite while preserving the legacy fixtures' other D1 stubs.
export function memberSqlFixture(env:any,collections:Map<string,Map<string,Record<string,unknown>>>){
  const original=env.DB;
  const open=()=>{
    const {DatabaseSync}=(process as any).getBuiltinModule('node:sqlite');
    const sql=new DatabaseSync(':memory:');
    sql.exec('CREATE TABLE kv_records(collection TEXT,id TEXT,record_json TEXT,created_at TEXT,updated_at TEXT,PRIMARY KEY(collection,id)); CREATE TABLE auth_sessions(email TEXT)');
    const insert=sql.prepare('INSERT INTO kv_records VALUES(?,?,?,0,0)');
    for(const [name,rows] of collections)for(const [id,value] of rows)insert.run(name,id,JSON.stringify(value));
    return sql;
  };
  env.DB={...original,prepare(query:string){
    const fallback=original.prepare(query);
    return {bind(...args:any[]){
      const bound=fallback.bind(...args);
      return {...bound,query,args,async all(){
        if(!query.startsWith('SELECT collection,id,record_json FROM kv_records')&&!query.startsWith('SELECT id,record_json FROM kv_records')&&!query.startsWith("SELECT id FROM kv_records WHERE collection='projects'"))return bound.all();
        const sql=open();
        try{return {results:sql.prepare(query).all(...args)}}finally{sql.close()}
      }};
    }};
  },async batch(items:any[]){
    const sql=open();
    try{
      const results=items.map(item=>({meta:sql.prepare(item.query).run(...item.args)}));
      collections.clear();
      for(const row of sql.prepare('SELECT * FROM kv_records').all()){
        if(!collections.has(row.collection))collections.set(row.collection,new Map());
        collections.get(row.collection)!.set(row.id,JSON.parse(row.record_json));
      }
      return results;
    }finally{sql.close()}
  }};
}
