/** #216: cooperative page hides tax until attested and keeps recovery in view. */
import path from 'path';
import test from 'tape';
import * as build from '../src/lib/build';
import { signIn, session } from '../src/lib/session';
import { LANGUAGES } from '../src/locales';
import { VIEWER_PAGES } from '../src/lib/credentials';
import { mountPage, settle, textOf } from './sfc';
import { CIT_RETURN_PAYABLE } from '../gallery/sample/citReturn';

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
    exempt:[{line:'Nông nghiệp',year:2027,revenue:'15000000.00',reason:'Nông nghiệp hợp tác xã',basis:'Art. 4(1)'}],exemptRevenue:'15000000.00',withheldReturns:[],financialIncomeToSort:'20000.00',financialUnsorted:[{date:'2027-11-20',referenceType:'JournalEntry',referenceName:'JV-216',revenue:'20000.00'}],missingInterest:[],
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

test('#216: offsetting 515 vouchers and a withheld earlier-year return stay visible and recoverable', async (t) => {
  signedIn();
  const data = answer(choice(2027));
  data.tax.toSort = [];
  data.tax.toSortRevenue = '0.00';
  data.tax.financialIncomeToSort = '0.00';
  data.tax.financialUnsorted = [
    {date:'2027-11-20',referenceType:'JournalEntry',referenceName:'JV-PLUS',revenue:'100.00'},
    {date:'2027-11-21',referenceType:'JournalEntry',referenceName:'JV-MINUS',revenue:'-100.00'},
  ];
  data.tax.withheldReturns = [{originalSale:'INV-OLD',originalYear:2026,line:'Ngành cũ',revenue:'-10000000.00',reasonCode:'methodMissing'}];
  data.choices[0].financialIncomeVouchers = data.tax.financialUnsorted.map((x:Any) => ({...x,identifiedInterest:false}));
  const page = await mount(data);
  t.equal(page.byTest('coop-financial-unsorted').length, 2, 'both offsetting references are shown');
  t.equal(page.byTest('coop-withheld-return').length, 1, 'the original sale and method reason are shown');
  t.ok(flat(page.one('coop-withheld-return')).includes('INV-OLD'));
  t.ok(page.one('coop-result-interest'), '515 has a direct result action despite a zero net');
  t.deepEqual(page.byTest('coop-result-year').map((x:Any) => x.props['data-year']), [2026], 'only the earlier year with a resolvable method gap is offered');
  t.ok(flat(page.one('coop-unresolved-counts')).includes('2 unidentified'));
  page.unmount();
  t.end();
});

test('#216: a failed cooperative choice read hides the profit return until a successful retry', async (t) => {
  signedIn();
  let fail = true;
  let reads = 0;
  const page = await mountPage(path.resolve(__dirname, '../src/pages/CitReturn.vue'), {
    route: '/cit-return?year=2028',
    mocks: {
      'lib/build': { ...build, checkBuild: async () => false },
      'lib/useApi': { api: {
        view: async (_token:string, name:string) => {
          if (name === 'cit-return-choices') {
            reads++;
            if (fail) throw new Error('synthetic read failure');
            return { citReturnChoices: null, cooperativeRevenueMethodAttested: true };
          }
          if (name === 'cit-return') return { citReturn: CIT_RETURN_PAYABLE };
          if (name === 'accounts') return { accounts: [] };
          return {};
        },
      }, token: () => TOKEN, handleError: (e:unknown) => String((e as Error).message) },
    },
  });
  await settle(8);
  t.ok(page.one('cit-return-method-unknown'), 'failed status is explicit');
  t.notOk(page.one('cit-return-profit-method-comparison'), 'unknown is not attested');
  t.notOk(page.one('cit-return-sheet'), 'no normal payable sheet despite a successful return read');
  t.notOk(page.one('cit-return-comparison-frame'), 'no comparison sheet before status is known');
  t.notOk(page.one('cit-return-print'), 'no export action');
  const retry = async () => {
    (page.one('cit-return-method-retry')!.props.onClick as () => void)();
    await settle(8);
  };
  await retry();
  t.equal(reads, 2, 'a failed retry made another choice read');
  t.ok(page.one('cit-return-method-unknown'), 'failed retry stays closed');
  fail = false;
  await retry();
  t.equal(reads, 3, 'successful retry read the choice');
  t.notOk(page.one('cit-return-method-unknown'), 'unknown state clears');
  t.ok(page.one('cit-return-profit-method-comparison'), 'attested notice appears');
  t.ok(page.one('cit-return-comparison-frame'), 'formal rows are comparison-only');
  t.ok(page.one('cit-return-comparison-form-title'), 'inputs stay labelled as comparison while scrolling');
  t.notOk(page.one('cit-true-up'), 'the profit-method true-up action is absent');
  t.notOk(page.one('cit-return-print'), 'attested return still cannot be exported');
  page.unmount();
  t.end();
});

test('#216: the year-specific server method wins over the current organization type', async (t) => {
  for (const attested of [true, false]) {
    signedIn();
    Object.assign(session.companyView!, { organizationType: 'enterprise' });
    const page = await mountPage(path.resolve(__dirname, '../src/pages/CitReturn.vue'), {
      route: '/cit-return?year=2028',
      mocks: {
        'lib/build': { ...build, checkBuild: async () => false },
        'lib/useApi': { api: {
          view: async (_token:string, name:string) => {
            if (name === 'cit-return-choices') return { citReturnChoices: null, cooperativeRevenueMethodAttested: attested };
            if (name === 'cit-return') return { citReturn: CIT_RETURN_PAYABLE };
            if (name === 'accounts') return { accounts: [] };
            return {};
          },
        }, token: () => TOKEN, handleError: (e:unknown) => String((e as Error).message) },
      },
    });
    await settle(8);
    t.equal(!!page.one('cit-return-comparison-frame'), attested, `historical method ${attested}: comparison frame`);
    t.equal(!!page.one('cit-return-sheet'), !attested, `historical method ${attested}: normal preview only after false`);
    t.equal(!!page.one('cit-return-print'), !attested, `historical method ${attested}: export follows server status`);
    if (attested) t.notOk(page.one('cit-true-up'), 'attested comparison cannot set a profit-method true-up');
    page.unmount();
  }
  t.end();
});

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

test('#319: a month of income in advance is asked about beside the result', async t => {
  signedIn();
  const data=answer(choice(2027));
  const said='1.000.000 tháng này trên hóa đơn SINV-1001.';
  data.tax.toSort.push({line:null,year:2027,revenue:'1000000.00',reason:'-',spread:{entry:'JV-319',words:[{en:said,vi:said,pl:said}],documents:[{schemaName:'JournalEntry',name:'JV-319'},{schemaName:'SalesInvoice',name:'SINV-1001'}]}});
  const p=await mount(data);
  t.match(p.text('coop-result').replace(/\s+/g,' '),/1,000,000 of income paid ahead still needs a tax review/);
  t.ok(p.where('id','income-ahead-JV-319').length,'the row the button goes to');
  t.equal(p.byTest('coop-revenue-spread').length,1);
  p.unmount();
  const q=await mount(answer(choice(2027)));
  t.notOk(q.one('revenue-tax-ahead'),'nothing to ask without one');
  q.unmount();t.end();
});

test('cooperative words exist in all three languages',t=>{
  for(const lang of LANGUAGES) {
    const m=lang.messages as Record<string,string>;
    for(const key of ['coopRevenue.title','coopRevenue.profitDestination','coopRevenue.incomplete','coopRevenue.exemptNeedsBasis']) t.ok(m[key],`${lang.code} ${key}`);
  }
  t.end();
});
