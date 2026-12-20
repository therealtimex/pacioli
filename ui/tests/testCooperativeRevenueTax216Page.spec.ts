/** #216: cooperative page hides tax until attested and keeps recovery in view. */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import { signIn, session } from '../src/lib/session';
import { LANGUAGES } from '../src/locales';
import { VIEWER_PAGES } from '../src/lib/credentials';
import { mountPage, settle, textOf } from './sfc';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const PAGE = path.resolve(__dirname, '../src/pages/CooperativeRevenueTax.vue');
const TOKEN = 'synthetic-cooperative-owner';
function signedIn(lang:'en'|'vi'|'pl'='en', who:'owner'|'viewer'='owner') {
  const g=globalThis as Any;
  if (typeof navigator === 'undefined') Object.defineProperty(globalThis,'navigator',{configurable:true,value:{language:'en'}});
  if (!('window' in g)) g.window={addEventListener(){},removeEventListener(){},matchMedia:()=>({matches:false})};
  signIn(TOKEN,'Chủ HTX Mẫu',who==='viewer'?'viewer':'approver',null,who==='viewer'?'VIEW-1':'owner');
  Object.assign(session,{lang,company:{id:'coop-sample',name:'HTX Mẫu',currency:'VND'},companyView:{companyName:'HTX Mẫu',currency:'VND',country:'Vietnam',organizationType:'cooperative'}});
}
const row=(kind:string,percent:string,revenue:string,amount:string|null) => ({kind,percent,businessLines:['Ngành mẫu'],revenue,amount});
const setup=(year:number,saved:Any=null) => ({year,asOf:`${year}-12-31`,saved,
  lines:[{businessLine:'Ngành mẫu',revenueYearToDate:'100000000.00',choice:null}],noLineRevenue:null,
  kinds:[{kind:'services',percent:'5'},{kind:'educationHealthArts',percent:'2'},{kind:'goods',percent:'1'},{kind:'other',percent:'2'}],financialIncomeVouchers:[]});
const choice=(year:number) => ({year,eligible:true,lines:[{businessLine:'Ngành mẫu',kind:'services',exempt:false,exemptReason:null,exemptBasis:null}],interest:[],savedOn:'2027-12-18',approverId:'Chủ HTX Mẫu',reason:'Synthetic',actionId:'APA-0216'});
function answer(saved:Any=null):Any { return {quarter:'2027-Q4',from:'2027-10-01',to:'2027-12-31',wholeQuarter:true,askedIgnored:null,
  quarters:[{quarter:'2027-Q4',from:'2027-10-01',to:'2027-12-31'}],
  tax:{year:2027,choice:saved,rows:[row('services','5','100000000.00',saved?'5000000.00':null),row('educationHealthArts','2','0.00',saved?'0.00':null),row('goods','1','0.00',saved?'0.00':null),row('other','2','0.00',saved?'0.00':null)],
    toSort:[{line:'Ngành cũ',year:2026,revenue:'5000000.00',reason:'Missing kind'}],toSortRevenue:'5000000.00',
    exempt:[{line:'Nông nghiệp',year:2027,revenue:'15000000.00',reason:'Nông nghiệp hợp tác xã',basis:'Art. 4(1)'}],exemptRevenue:'15000000.00',financialIncomeToSort:'20000.00',missingInterest:[],
    totals:{revenue:'120000000.00',citSubtotal:saved?'5000000.00':null,complete:false,incomplete:['sort']}},
  choices:[setup(2027,saved),setup(2026)]}; }
let posts:Any[]=[];
async function mount(data:Any) {
  posts=[];
  const p=await mountPage(PAGE,{route:'/cooperative-revenue-tax?quarter=2027-Q4',mocks:{
    'lib/build':{...build,checkBuild:async()=>false},
    'lib/useApi':{api:{view:async()=>({cooperativeRevenueTax:data}),setApprovalSettings:async(_t:string,body:Any)=>{posts.push(body);return {settings:{},cooperativeRevenueChoiceRequest:{year:body.cooperativeRevenueChoice.year,changed:true,actionId:'APA-0216'}};}},token:()=>TOKEN,handleError:(e:unknown)=>String((e as Error).message??e)},
  }});
  for(let i=0;i<5;i++) await settle(2);
  return p;
}
const flat=(v:Any)=>v?textOf(v).replace(/\s+/g,' ').trim():'';
const set=(n:Any,value:string)=>{for(const key of ['onInput','onChange','onUpdate:modelValue']){const h=n?.props[key];for(const f of Array.isArray(h)?h:[h])if(typeof f==='function')f(key==='onUpdate:modelValue'?value:{target:{value}});}};

test('first visit hides every CIT figure until an audited annual answer',async t=>{
  signedIn(); const p=await mount(answer());
  t.ok(p.text('coop-result').includes('Confirm the annual method'));
  t.notOk(p.one('coop-activity'),'no row-level tax before attestation');
  t.notOk(p.text('coop-result').includes('5,000,000'),'no payable-looking subtotal');
  // The method card is not a button: use its first explicit action.
  const buttons=p.where('id','coop-open-2027');
  t.ok(buttons.length,'a year-specific owner action exists');
  const click=buttons[0]?.props.onClick as (()=>unknown)|undefined; if(click) await click();
  await settle(2);
  t.ok(p.one('coop-form'),'annual choice opens in place');
  set(p.where('id','coop-eligible')[0],'yes');
  set(p.where('id','coop-kind-0')[0],'services');
  set(p.where('id','coop-reason')[0],'Owner statement and activity review');
  await settle(2);
  await (p.one('coop-form')!.children.find((x:Any)=>x.tag==='form')!.props.onSubmit as (e:Any)=>unknown)({preventDefault(){}});
  await settle(2);
  t.equal(posts[0]?.cooperativeRevenueChoice?.eligible,true,'the owner attestation was sent');
  t.equal(posts[0]?.cooperativeRevenueChoice?.year,2027,'for the selected year');
  t.equal(posts[0]?.reason,'Owner statement and activity review','with a reason');
  p.unmount();t.end();
});

test('attested incomplete result is provisional, adjacent to exclusions and year-specific recovery',async t=>{
  signedIn('vi'); const p=await mount(answer(choice(2027)));
  const result=p.text('coop-result');
  t.ok(result.includes('chưa đầy đủ') && result.includes('chưa phân loại') && result.includes('khai miễn thuế'),'figure, incomplete state and exclusions share a card');
  t.ok(p.one('coop-activity'),'activity table appears after attestation');
  t.ok(p.text('coop-exclusions').includes('2026'),'earlier credit-note year is visible');
  t.ok(p.one('coop-profit-link'),'secondary profit-method link appears');
  t.ok(p.where('id','coop-open-2026').length,'earlier year has its own action');
  t.ok(VIEWER_PAGES.has('cooperative-revenue-tax'),'viewer may read the page');
  p.unmount();
  signedIn('pl','viewer'); const q=await mount(answer(choice(2027)));
  t.notOk(q.where('id','coop-open-2027').length,'viewer cannot edit the owner choice');
  t.ok(flat(q.root).includes('właściciel'),'viewer sees a read-only owner instruction');
  q.unmount();t.end();
});

test('cooperative words exist in all three languages',t=>{
  for(const lang of LANGUAGES) {
    const m=lang.messages as Record<string,string>;
    for(const key of ['coopRevenue.title','coopRevenue.profitDestination','coopRevenue.incomplete','coopRevenue.exemptNeedsBasis']) t.ok(m[key],`${lang.code} ${key}`);
  }
  t.end();
});
