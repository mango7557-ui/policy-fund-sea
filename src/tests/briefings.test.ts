import {describe,it,expect} from 'vitest';
import {parseBriefings,findBriefings} from '../briefings';
describe('briefing data',()=>{
 it('rejects unsafe images and malformed dates',()=>{for(const src of ['javascript:alert(1)','data:text/html,hi','//evil.test/a'])expect(()=>parseBriefings([{title:'a',src}])).toThrow();expect(()=>parseBriefings([{title:'a',date:'2026-02-30'}])).toThrow();});
 it('keeps legacy cards and searches the full body in latest order',()=>{const cards=parseBriefings([{title:'old',body:'고용 지원',date:'2026-11-30'},{title:'new',body:'고용 안내',date:'2026-12-14'}]);expect(findBriefings(cards,' 고용 ').map(v=>v.card.title)).toEqual(['new','old']);expect(cards[0].src).toBe('');expect(findBriefings(cards,'없는 단어')).toEqual([]);});
 it('rejects broken imports rather than silently discarding cards',()=>{expect(()=>parseBriefings({})).toThrow();expect(()=>parseBriefings([{title:' '}])).toThrow();expect(()=>parseBriefings(Array(201).fill({title:'a'}))).toThrow();});
});
