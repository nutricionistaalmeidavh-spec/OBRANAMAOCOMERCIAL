// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderFieldProjectSwitch } from './field-project-switch';

const works=[{id:'p1',name:'Norte',company:'A',current:true},{id:'p2',name:'Sul',company:'A',current:false}];
const select=()=>document.querySelector<HTMLSelectElement>('#fieldProjectSwitch select');
const choose=async(id:string)=>{select()!.value=id;select()!.dispatchEvent(new Event('change'));await new Promise(resolve=>setTimeout(resolve))};

describe('seletor de obra dentro do Obra360',()=>{
  beforeEach(()=>{localStorage.clear();document.body.innerHTML='<div class="shell"><main id="content"></main></div>'});
  it('aparece só para quem tem mais de uma obra e separa por empresa',()=>{
    const options={beforeSwitch:async()=>true,reload:vi.fn()};
    renderFieldProjectSwitch(works.slice(0,1),options);expect(select()).toBeNull();
    renderFieldProjectSwitch(works,options);expect(select()!.value).toBe('p1');expect(document.querySelector('optgroup')).toBeNull();
    renderFieldProjectSwitch([...works,{id:'p3',name:'Leste',company:'B',current:false}],options);
    expect([...document.querySelectorAll('optgroup')].map(group=>group.label)).toEqual(['A','B']);
    expect(document.querySelectorAll('#fieldProjectSwitch')).toHaveLength(1);
  });
  it('só troca depois de tratar o que ainda não foi enviado',async()=>{
    const reload=vi.fn(),beforeSwitch=vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    renderFieldProjectSwitch(works,{beforeSwitch,reload});
    await choose('p2');expect(reload).not.toHaveBeenCalled();expect(select()!.value).toBe('p1');expect(localStorage.getItem('obn:selected-project')).toBeNull();
    await choose('p2');expect(reload).toHaveBeenCalledOnce();expect(localStorage.getItem('obn:selected-project')).toBe('p2');
  });
});
