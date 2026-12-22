import {describe,expect,it} from 'vitest';
import {fillFromSchedule,invalidRow,monthRows,rowHours,SCHEDULE_NOTE} from './premium-time-fill';
const point={jornada_inicio:'07:00',intervalo_inicio:'11:00',intervalo_fim:'12:00',jornada_fim:'17:00'};
describe('completar pela jornada prevista',()=>{
 it('usa o horário contratado exato, identifica a origem e para em hoje',()=>{
  const {rows,filled}=fillFromSchedule(monthRows('2026-12',[{id:1,data:'2026-12-02',tipo:'falta',observacoes:'Atestado'}]),point,'2026-12-08','2026-12-02');
  expect(filled).toBe(6);
  expect(rows[0].tipo).toBe('');
  expect(rows[1]).toMatchObject({tipo:'falta',observacoes:'Atestado'});
  expect(rows[2]).toMatchObject({tipo:'trabalho',entrada:'07:00',intervalo_saida:'11:00',intervalo_entrada:'12:00',saida:'17:00',observacoes:SCHEDULE_NOTE});
  expect([rows[4].tipo,rows[5].tipo]).toEqual(['sabado','domingo']);
  expect(rows[8].tipo).toBe('');
  expect(new Set(rows.filter(row=>row.tipo==='trabalho').map(row=>row.entrada)).size).toBe(1);
 });
 it('recusa jornada incompleta e aponta horário fora de ordem',()=>{
  expect(()=>fillFromSchedule(monthRows('2026-12',[]),{...point,jornada_fim:null},'2026-12-08')).toThrow('jornada prevista');
  expect(rowHours({tipo:'trabalho',entrada:'07:02',intervalo_saida:'11:00',intervalo_entrada:'12:00',saida:'17:02'})).toBe(9);
  expect(invalidRow({tipo:'trabalho',entrada:'08:00',intervalo_saida:'07:00',intervalo_entrada:'12:00',saida:'17:00'})).toBe(true);
 });
});
