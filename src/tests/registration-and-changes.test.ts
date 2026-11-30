import { expect,it } from 'vitest';
import { registrationCandidates,confirmedRegistration } from '../engines/registration-ocr';
import { compareReports } from '../engines/report-changes';
import { createConsultationReport } from '../engines/consultation-report';
it('extracts only labelled fields and never applies without confirmation',()=>{
  const c=registrationCandidates('사업자등록증\n등록번호 : 123-45-67890\n상호 : 시험상점\n개업연월일 : 2024년 2월 29일\n일반과세자\n주민등록번호 900101-1234567');
  expect(c).toEqual({registrationNo:'123-45-67890',tradeName:'시험상점',opened:'2024-02-29',vat:'일반과세'});
  expect(()=>confirmedRegistration(c,false)).toThrow();
  expect(confirmedRegistration({...c,residentNo:'900101-1234567'},true)).not.toHaveProperty('residentNo');
  expect(registrationCandidates('개업일 : 2023년 2월 29일')).not.toHaveProperty('opened');
  expect(registrationCandidates('전화 123-45-67890')).not.toHaveProperty('registrationNo');
});
it('compares only the same company and site with clear period boundaries',()=>{
  const a=createConsultationReport({profile:{companyId:'A',siteId:'1',period:'2025년',sales:'1,000'}},[]);
  const b=createConsultationReport({profile:{companyId:'A',siteId:'1',period:'2026년',sales:'2000'}},[]);
  a.createdAt='2025-01-01T00:00:00Z';b.createdAt='2026-01-01T00:00:00Z';
  expect(compareReports(a,b)[0].note).toContain('단정하지');
  b.profile!.period='2025년';expect(compareReports(a,b)[0].note).toContain('차이 1,000만원');
  b.profile!.siteId='2';expect(compareReports(a,b)).toEqual([]);
  b.profile!.siteId='1';b.profile!.companyId='B';expect(compareReports(a,b)).toEqual([]);
});
