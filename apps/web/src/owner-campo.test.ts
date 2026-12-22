// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { bindOwnerCampo, ownerCampoSection } from './owner-campo';

const item={id:'a'.repeat(32),nome:'<img src=x onerror=1>',plano:'Essencial',contato:'',criadaEm:'2026-12-22T00:00:00Z',situacao:'no_ar',alertas:['Banco acima de 80% do limite gratuito'],ultimo:{versao:'0.5.0',nicho:'cftv',url:'javascript:alert(1)',usuarios:2,aparelhos:1,posicoes24h:10,ordens30d:3,bancoBytes:5e5,arquivosBytes:2e6,backupEm:null,recebidoEm:'2026-12-22T10:00:00Z'}};
describe('seção Campo e Rastreio',()=>{
  it('mostra saúde e alertas sem executar conteúdo recebido e exibe a chave ao cadastrar',async()=>{
    document.body.innerHTML=ownerCampoSection();
    const api={get:vi.fn().mockResolvedValue({data:{instalacoes:[item],versaoMaisNova:'0.5.0',resumo:{total:1,noAr:1,semSinal:0,comAlerta:1}}}),post:vi.fn().mockResolvedValue({data:{chave:'campo_teste'}}),put:vi.fn()};
    await bindOwnerCampo(api as never);
    expect(document.querySelector('.owner-campo-card img')).toBeNull();expect(document.querySelector('.owner-campo-card a')).toBeNull();
    expect(document.body.textContent).toContain('Banco acima de 80% do limite gratuito');expect(document.querySelector('.is-no_ar')?.textContent).toBe('No ar');
    const form=document.querySelector<HTMLFormElement>('[data-campo-form]')!;form.querySelector<HTMLInputElement>('[name="nome"]')!.value='Empresa QA';
    form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
    await vi.waitFor(()=>expect(document.querySelector('[data-campo-key] code')?.textContent).toBe('campo_teste'));
    expect(api.post).toHaveBeenCalledWith('/api/owner/campo',{nome:'Empresa QA',plano:'Essencial',contato:''});
  });
});
