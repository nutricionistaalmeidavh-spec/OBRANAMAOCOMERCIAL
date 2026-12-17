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

// Adapt legacy synchronous service BEGIN/COMMIT/ROLLBACK to one workerd
// transactionSync. A caught rollback poisons the outer transaction: partial
// writes cannot be committed by a later successful return.
export function withDurableRepositoryTransaction(storage,callback){
  return storage.transactionSync(()=>{
    const connection=durableRepositoryConnection(storage);
    let opened=false,rolledBack=false;
    connection.exec=command=>{
      const sql=String(command).trim().replace(/;$/,'').trim().toUpperCase();
      if(sql==='BEGIN IMMEDIATE'||sql==='BEGIN'||sql==='BEGIN TRANSACTION'){
        if(opened||rolledBack)throw Error('Transação interna incompatível');
        opened=true;return;
      }
      if(sql==='COMMIT'){if(!opened||rolledBack)throw Error('Commit interno inválido');opened=false;return}
      if(sql==='ROLLBACK'){rolledBack=true;opened=false;return}
      throw Error('Comando transacional não permitido no adaptador');
    };
    const result=callback(connection);
    if(result&&typeof result.then==='function')throw Error('Operação transacional deve ser síncrona');
    if(opened||rolledBack)throw Error('Operação interna não confirmou a transação');
    return result;
  });
}
