const TZ = 'Asia/Tokyo';
const HEADERS = {
 Daily_Log:['date','task_id','category','name','status','target_json','actual_json','location','rest','updated_at'],
 Training_Menu:['weekday','category','task_id','name','target_json'],
 Goals:['task_id','weight_kg'],
 Assessments:['date','metric','value','unit'],
 AI_Review:['date','period','review'],
 Days:['date','location','rest','revision']
};
function setup(){
 const ss=SpreadsheetApp.getActiveSpreadsheet();
 if(!ss)throw Error('スプレッドシートに紐づけて実行してください');
 PropertiesService.getScriptProperties().setProperty('SHEET_ID',ss.getId());
 ss.setSpreadsheetTimeZone(TZ);
 for(const [name,headers] of Object.entries(HEADERS)){
  const sh=ss.getSheetByName(name)||ss.insertSheet(name);
  if(sh.getLastRow()===0){sh.getRange(1,1,1,headers.length).setValues([headers]).setFontWeight('bold').setBackground('#243448').setFontColor('#ffffff');sh.setFrozenRows(1);}
  else if(JSON.stringify(sh.getRange(1,1,1,headers.length).getValues()[0])!==JSON.stringify(headers))throw Error('既存シートの列が異なります: '+name);
  if(['Daily_Log','Days','Assessments','AI_Review'].includes(name))sh.getRange('A:A').setNumberFormat('@');
 }
 const menu=ss.getSheetByName('Training_Menu');
 if(menu.getLastRow()===1){
 const rows=[];
 const add=(d,c,id,n,t)=>rows.push([d,c,id,n,JSON.stringify(t)]);
 [['words','パス単準1級',{words:100}],['listen','リスニング＋復習',{listen:11}],['shadow','シャドーイング',{shadow:10}],['speak','英会話',{speak:15}]].forEach(t=>add(-1,'english',...t));
 const chest=['chest','チェストプレス',{weight:null,reps:10,sets:3}],lat=['lat','ラットプルダウン',{weight:null,reps:10,sets:3}],plank=['plank','プランク',{seconds:30,sets:3}];
 const gym=[[['walk','軽いウォーキング',{minutes:20}]],[chest,lat,['push','腕立て伏せ',{reps:10,sets:2}],plank],[['cardio','有酸素運動',{minutes:40}]],[['leg','レッグプレス',{weight:null,reps:12,sets:3}],['calf','カーフレイズ',{reps:20,sets:3}],['squat','自重スクワット',{reps:15,sets:3}],plank],[['cardio','有酸素運動',{minutes:40}]],[chest,lat,['leg','レッグプレス',{weight:null,reps:10,sets:3}],['calf','カーフレイズ',{reps:20,sets:2}],plank],[['cardio','有酸素運動',{minutes:60}]]];
 gym.forEach((ts,d)=>ts.forEach(t=>add(d,'gym',...t)));
 menu.getRange(2,1,rows.length,5).setValues(rows);
 }
 const goals=ss.getSheetByName('Goals');if(goals.getLastRow()===1)goals.getRange(2,1,3,2).setValues([['chest',''],['lat',''],['leg','']]);
}
function db_(){const id=PropertiesService.getScriptProperties().getProperty('SHEET_ID');if(!id)throw Error('setup を先に実行してください');return SpreadsheetApp.openById(id)}
function doGet(){return HtmlService.createHtmlOutputFromFile('Index').setTitle('VIVANT LOG').addMetaTag('viewport','width=device-width, initial-scale=1')}
function rows_(name){return db_().getSheetByName(name).getDataRange().getValues().slice(1)}
function day_(v){return v instanceof Date?Utilities.formatDate(v,TZ,'yyyy-MM-dd'):String(v)}
function validDate_(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d)||!Number.isFinite(new Date(d+'T12:00:00Z').getTime())||new Date(d+'T12:00:00Z').toISOString().slice(0,10)!==d)throw Error('日付が不正です')}
function target_(v){const t=JSON.parse(v);const allowed=['words','listen','shadow','speak','weight','reps','sets','seconds','minutes'];if(!t||Array.isArray(t)||typeof t!=='object'||!Object.keys(t).length||Object.keys(t).some(k=>!allowed.includes(k)||!(t[k]===null&&k==='weight')&&!(typeof t[k]==='number'&&Number.isFinite(t[k])&&t[k]>=0&&t[k]<=100000)))throw Error('目標値が不正です');return t}
function getDay(date){validDate_(date);return readDay_(date)}
function readDay_(date){
 const weights={};rows_('Goals').forEach(r=>{if(typeof r[1]==='number'&&r[1]>0)weights[r[0]]=r[1]});
 const dow=new Date(date+'T12:00:00Z').getUTCDay();
 const day={date,location:'',rest:false,revision:0,english:[],gym:[],weights};
 const existing=rows_('Days').find(r=>day_(r[0])===date);
 if(existing){day.location=existing[1];day.rest=existing[2]===true;day.revision=Number(existing[3])||0;}
 const logs=rows_('Daily_Log').filter(r=>day_(r[0])===date);
 if(logs.length){logs.forEach(r=>{if(!['english','gym'].includes(r[2]))throw Error('記録カテゴリが不正です');day[r[2]].push({id:r[1],name:r[3],status:r[4],target:target_(r[5]),actual:r[6]?JSON.parse(r[6]):null})});}
 else rows_('Training_Menu').filter(r=>Number(r[0])===-1||Number(r[0])===dow).forEach(r=>{if(!['english','gym'].includes(r[1]))throw Error('メニューカテゴリが不正です');const t=target_(r[4]);if('weight'in t&&weights[r[2]]!==undefined)t.weight=weights[r[2]];day[r[1]].push({id:r[2],name:r[3],target:t,status:'pending',actual:null})});
 return day;
}
function saveDay(payload){
 validDate_(payload.date);
 const lock=LockService.getScriptLock();lock.waitLock(15000);
 try{
 const d=readDay_(payload.date);
 if(d.revision!==payload.revision)throw Error('別の端末で更新されました。再読込してください');
 if(!['','上野','本郷','秋葉原','岡崎','その他'].includes(payload.location)||typeof payload.rest!=='boolean')throw Error('入力が不正です');
 const now=new Date(), revision=d.revision+1, result=[];
 for(const g of ['english','gym']){
 if(!Array.isArray(payload[g])||payload[g].length!==d[g].length)throw Error('メニューが変更されました。再読込してください');
 for(let i=0;i<d[g].length;i++){
 const t=d[g][i],p=payload[g][i];if(t.id!==p.id||!['pending','done','modified','missed'].includes(p.status))throw Error('項目が不正です');
 let a=null;
 if(p.status==='done'){if(Object.values(t.target).some(v=>v===null))throw Error('重量を先に設定してください');a=t.target;}
 if(p.status==='missed')a=Object.fromEntries(Object.keys(t.target).map(k=>[k,0]));
 if(p.status==='modified'){a=p.actual;if(!a||Object.keys(a).length!==Object.keys(t.target).length||Object.keys(t.target).some(k=>!Object.hasOwn(a,k)||typeof a[k]!=='number'||!Number.isFinite(a[k])||a[k]<0||a[k]>100000))throw Error('実績を全て数値入力してください');}
 result.push([d.date,t.id,g,t.name,p.status,JSON.stringify(t.target),a===null?'':JSON.stringify(a),payload.location,payload.rest,now]);
 }}
 const ss=db_(),log=ss.getSheetByName('Daily_Log'),days=ss.getSheetByName('Days');
 // Existing daily records retain their row order; write the entire day as one block where possible.
 const lr=log.getDataRange().getValues();const indices=[];for(let i=1;i<lr.length;i++)if(day_(lr[i][0])===d.date)indices.push(i+1);
 if(indices.length===result.length&&indices.every((v,i)=>v===indices[0]+i))log.getRange(indices[0],1,result.length,10).setValues(result);
 else {if(indices.length)throw Error('Daily_Log の同日行が連続していません。シートを確認してください');log.getRange(log.getLastRow()+1,1,result.length,10).setValues(result);}
 const dr=days.getDataRange().getValues();const ix=dr.findIndex((r,i)=>i>0&&day_(r[0])===d.date);days.getRange(ix<0?days.getLastRow()+1:ix+1,1,1,4).setValues([[d.date,payload.location,payload.rest,revision]]);
 SpreadsheetApp.flush();return readDay_(d.date);
 }finally{lock.releaseLock()}
}
function setWeight(id,weight,date){validDate_(date);if(!['chest','lat','leg'].includes(id)||typeof weight!=='number'||!Number.isFinite(weight)||weight<=0||weight>1000)throw Error('重量が不正です');const lock=LockService.getScriptLock();lock.waitLock(15000);try{const s=db_().getSheetByName('Goals'),r=s.getDataRange().getValues(),i=r.findIndex((v,j)=>j>0&&v[0]===id);s.getRange(i<0?s.getLastRow()+1:i+1,1,1,2).setValues([[id,weight]]);SpreadsheetApp.flush();return readDay_(date)}finally{lock.releaseLock()}}
