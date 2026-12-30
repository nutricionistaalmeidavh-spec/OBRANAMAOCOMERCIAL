import {expect,it} from 'vitest';
import {canOpenScreen} from './premium-access';
it('esconde só as telas sem permissão de consulta',()=>{
 const permissions={core:['view'],operation:['view'],planning:['view'],finance:[],rh:[],documents:['view']};
 for(const path of ['/obras','/rdo','/medicoes','/documentos','/configuracoes'])expect(canOpenScreen(path,permissions),path).toBe(true);
 for(const path of ['/','/dre','/estoque','/rh/folha','/rh/modelos'])expect(canOpenScreen(path,permissions),path).toBe(false);
 expect(canOpenScreen('/dre',undefined)).toBe(true);
});
