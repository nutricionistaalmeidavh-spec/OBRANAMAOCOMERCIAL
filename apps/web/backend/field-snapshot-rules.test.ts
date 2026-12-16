import { describe, expect, it } from 'vitest'
import { restrictForemanSnapshot } from './field-snapshot-rules'

const canonical = () => ({
  _remote:{revision:7},
  project:{name:'Obra A'},
  settings:{start:'07:30'},
  employees:[{id:'emp-1',name:'Ana',cpf:'123',frontKey:'afaq:0',attendance:'unmarked'}],
  desktopBridge:{rdos:[{localId:10,sourceDeviceId:'desktop-1'}]},
  days:{'2026-11-15':{date:'2026-11-15',attendance:{'emp-1':'present'},presentCount:1,
    sessions:[],plans:[],rdoStatus:'draft',materials:[]}},
  floors:[],issues:[],history:[]
})

describe('Foreman field-only snapshot',()=>{
 it('allows operational RDO and materials without replacing administrative data',()=>{
   const original=canonical(),submitted=structuredClone(original)
   submitted.days['2026-11-15'].materials=[{id:'tube',descricao:'Tubo PVC',unidade:'m',quantidade:4}]
   submitted.days['2026-11-15'].rdoStatus='ready_for_desktop'
   const out=restrictForemanSnapshot(submitted,original)
   expect(out.days['2026-11-15'].materials).toHaveLength(1)
   expect(out.settings).toEqual(original.settings)
   expect(out.desktopBridge).toEqual(original.desktopBridge)
 })
 it('rejects forged attendance and employee data changes',()=>{
   const original=canonical(),submitted=structuredClone(original)
   submitted.days['2026-11-15'].attendance['emp-1']='absent'
   expect(()=>restrictForemanSnapshot(submitted,original)).toThrow(/presença|presenca|autorizad/i)
   submitted.days['2026-11-15'].attendance['emp-1']='present'
   submitted.employees[0].cpf='999'
   expect(()=>restrictForemanSnapshot(submitted,original)).toThrow(/colaborador|autorizad/i)
 })
 it('cannot forge attendance or compensation balances through the full snapshot',()=>{
   const original=canonical(), submitted=structuredClone(original)
   submitted.employees[0].attendance='absent'
   expect(()=>restrictForemanSnapshot(submitted,original)).toThrow(/colaborador|autorizad/i)
   submitted.employees[0].attendance='unmarked'
   submitted.employees[0].compensationDays=99
   expect(()=>restrictForemanSnapshot(submitted,original)).toThrow(/colaborador|autorizad/i)
 })
 it('cannot alter project, settings, or desktop bridge',()=>{
   const original=canonical(),submitted=structuredClone(original)
   submitted.project.name='Outra obra'
   expect(()=>restrictForemanSnapshot(submitted,original)).toThrow(/administra|permiss/i)
 })
})

it('accepts the encarregado first edit on a day the server created by continuity (null vs 0 counts)',()=>{
  const current={employees:[],days:{'2026-12-16':{date:'2026-12-16',presentCount:null,absentCount:null,attendance:{},assignments:[],events:[],note:''}},_remote:{dayKeys:['2026-12-16']}}
  const input={employees:[],days:{'2026-12-16':{date:'2026-12-16',presentCount:0,absentCount:0,attendance:{},assignments:[],events:[],note:'Choveu'}}}
  const out=restrictForemanSnapshot(input,current)
  expect(out.days['2026-12-16'].note).toBe('Choveu')
  expect(out.days['2026-12-16'].presentCount).toBeNull()
  // A real attendance change still belongs to the authorized team record.
  expect(()=>restrictForemanSnapshot({...input,days:{'2026-12-16':{...input.days['2026-12-16'],presentCount:3}}},current)).toThrow('Presença deve ser alterada')
  expect(()=>restrictForemanSnapshot({...input,days:{'2026-12-16':{...input.days['2026-12-16'],attendance:{e1:'present'}}}},current)).toThrow('Presença deve ser alterada')
})
