// Only application-owned SQL. Adapt Node SQLite named parameters for workerd.
function boundSql(sql,args){
  const named=args.length===1&&args[0]!==null&&typeof args[0]==='object'&&!ArrayBuffer.isView(args[0])&&!Array.isArray(args[0]);
  if(!named)return {sql,args};
  const values=[];
  const text=sql.replace(/@[A-Za-z_][A-Za-z_0-9]*/g,key=>{
    const value=args[0][key.slice(1)];
    if(value===undefined)throw Error('Parâmetro SQL não informado: '+key);
    values.push(value);return '?';
  });
  return {sql:text,args:values};
}
export function durableRepositoryConnection(storage){
  return {prepare(sql){
    const rows=(...args)=>{const bound=boundSql(sql,args);return storage.sql.exec(bound.sql,...bound.args).toArray()};
    return {all:rows,get:(...args)=>rows(...args)[0],run(...args){
      rows(...args);
      const [result]=storage.sql.exec('SELECT changes() AS changes, last_insert_rowid() AS lastInsertRowid').toArray();
      return result;
    }};
  }};
}
