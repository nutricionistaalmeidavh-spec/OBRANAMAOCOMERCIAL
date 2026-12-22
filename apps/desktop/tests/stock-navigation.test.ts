import { describe, expect, it } from 'vitest'
import { ROUTES, COMMAND_NAVIGATION_GROUPS, CLASSIC_NAVIGATION_GROUPS, routeMeta } from '../src/routes/registry'
import { groupStockMovements } from '../src/utils/operational-sheet'
import { readFileSync } from 'node:fs'
describe('Estoque: descoberta e saldos canônicos',()=>{
  it('oferece acesso explícito nos dois layouts',()=>{
    expect(ROUTES.stock).toBe('/estoque')
    for(const groups of [COMMAND_NAVIGATION_GROUPS,CLASSIC_NAVIGATION_GROUPS]){
      expect(groups.flatMap(group=>group.items).filter(item=>item.to===ROUTES.stock)).toHaveLength(1)
      expect(groups.flatMap(group=>group.items).find(item=>item.to===ROUTES.stock)?.label).toBe('Estoque')
    }
    expect(routeMeta('/estoque').label).toBe('Estoque')
  })
  it('agrupa Estoque e Compras em Suprimentos, fora do Financeiro',()=>{
    for(const groups of [COMMAND_NAVIGATION_GROUPS,CLASSIC_NAVIGATION_GROUPS]){
      const supplies=groups.find(group=>group.label==='Suprimentos')
      expect(supplies?.items[0]?.to).toBe(ROUTES.stock)
      expect(groups.find(group=>group.label==='Financeiro')?.items.some(item=>item.to===ROUTES.stock)??false).toBe(false)
    }
    expect(routeMeta('/estoque').section).toBe('Suprimentos')
  })
  it('mantém o importador XML em Compras e a previsão de entradas em Estoque',()=>{
    const stock=readFileSync(new URL('../src/pages/StockPage.tsx',import.meta.url),'utf8')
    const purchases=readFileSync(new URL('../src/pages/ProcurementPage.tsx',import.meta.url),'utf8')
    expect(stock).not.toContain('NfePreviewSection')
    expect(stock).toContain('Entradas previstas')
    expect(purchases).toContain('id="notas-recebidas"')
    expect(purchases).toContain('NfePreviewSection')
    expect(purchases).not.toContain('StockWorkspace')
  })
  it('preserva saldo, unidade e etapa ao reutilizar o ledger',()=>{
    const rows=groupStockMovements([{descricao:'Tubo',unidade:'m',frente_id:1,tipo:'entrada',quantidade:10},{descricao:'Tubo',unidade:'m',frente_id:1,tipo:'saida',quantidade:2},{descricao:'Tubo',unidade:'un',frente_id:1,tipo:'entrada',quantidade:3}])
    expect(rows.find(row=>row.unidade==='m')?.saldo).toBe(8)
    expect(rows.find(row=>row.unidade==='un')?.saldo).toBe(3)
  })
})
describe('Vínculo do celular visível no Painel',()=>{
  it('pergunta uma única vez, só quando há risco de misturar obras',()=>{
    const banner=readFileSync(new URL('../src/components/SyncBindingBanner.tsx',import.meta.url),'utf8')
    expect(readFileSync(new URL('../src/pages/DashboardPage.tsx',import.meta.url),'utf8')).toContain('<SyncBindingBanner/>')
    expect(banner).toContain('configureSync')
    expect(banner).toContain("startsWith('Falta dizer')")
    expect(banner).toContain('separateSync')
    expect(banner).not.toMatch(/\.nome\s*===|toLowerCase\(\)\s*===/)
  })
})
