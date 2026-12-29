import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const here=dirname(fileURLToPath(import.meta.url))
const read=(relative:string)=>readFileSync(resolve(here,relative),'utf8')

describe('ArtiSys commercial desktop redesign contract',()=>{
  it('loads the web-derived ArtiSys desktop skin and RH layer after command center styles',()=>{
    const app=read('../src/App.tsx')
    expect(app).toContain("./modules/command-center/artisys-desktop.css")
    expect(app).toContain("./modules/command-center/artisys-rh.css")
  })

  it('uses the same core visual tokens as the commercial web product',()=>{
    const css=read('../src/modules/command-center/artisys-desktop.css')
    for(const token of ['#071a46','#0b59f5','#0bb8f0','#101936','#f5f7fc'])expect(css).toContain(token)
    expect(css).toContain('.command-sidebar')
    expect(css).toContain('.artisys-topbar')
    expect(css).toContain('.command-kpi')
    expect(css).toContain('.data-table')
  })

  it('brands the desktop shell as ArtiSys with the compact hub navigation',()=>{
    const shell=read('../src/modules/command-center/CommandCenterShell.tsx')
    const registry=read('../src/routes/registry.ts')
    expect(shell).toContain('ArtiSys')
    expect(shell).toContain('artisys-brand')
    expect(shell).toContain('artisys-topbar')
    expect(shell).toContain('artisysIcon')
    expect(shell).toContain('COMMAND_NAVIGATION_GROUPS')
    for(const route of ['/', '/assistente-ia', '/dre', '/financeiro', '/orcamento', '/medicoes', '/compras-contratos', '/obras', '/frentes', '/planejamento', '/rdo', '/tarefas', '/rh', '/rh/folha', '/configuracoes'])expect(registry).toContain(route)
    for(const group of ['Financeiro','Obras','Pessoas & RH','Configurações'])expect(registry).toContain(group)
  })

  it('gives RH a dedicated visual layer without changing its direct routes',()=>{
    const rh=read('../src/modules/command-center/artisys-rh.css')
    const hub=read('../src/pages/RhHubPage.tsx')
    for(const selector of ['.artisys-rh-hub','.artisys-rh-card','.time-filter','.print-batch-card','.wizard','.employee-name'])expect(rh).toContain(selector)
    expect(hub).toContain('artisys-rh-hub')
    for(const route of ['ROUTES.rhEmployees','ROUTES.rhAdmissions','ROUTES.rhCompensation','ROUTES.rhPayroll','ROUTES.rhTime','ROUTES.rhTemplates'])expect(hub).toContain(route)
  })

  it('usa só o layout atual: o clássico está desativado e a planilha de contas veio para a tela atual',()=>{
    for(const file of ['../src/App.tsx','../src/pages/SettingsPage.tsx','../electron/main.cjs','../electron/preload.cjs'])expect(read(file)).not.toMatch(/classic|changeLayout|set-layout|getLayout/i)
    expect(read('../src/App.tsx')).toContain('<CommandCenterShell>')
    expect(read('../src/modules/command-center/FinancePage.tsx')).toContain('<AccountsSheet')
  })
})
