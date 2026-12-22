// @vitest-environment happy-dom
import {expect,it} from 'vitest';
import {labelTables} from './premium-workspace';
it('só listas simples viram cartões; planilhas com campos ficam como tabela',()=>{
 const host=document.createElement('div');const head='<thead><tr><th>Nome</th><th>Valor</th><th>Status</th><th></th></tr></thead>';
 host.innerHTML=`<table>${head}<tbody><tr><td>A</td><td>1</td><td>ok</td><td>x</td></tr></tbody></table><table>${head}<tbody><tr><td>A</td><td><input></td><td>ok</td><td>x</td></tr></tbody></table><table>${head}<tbody><tr><td colspan="4">Vazio</td></tr></tbody></table>`;
 const stop=labelTables(host),tables=[...host.querySelectorAll('table')];
 expect(tables.map(table=>table.hasAttribute('data-cards'))).toEqual([true,false,false]);
 expect([...tables[0].querySelectorAll('td')].map(cell=>cell.getAttribute('data-label'))).toEqual(['Nome','Valor','Status','']);stop();
});
