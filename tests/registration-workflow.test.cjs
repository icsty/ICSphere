const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const ts=require('typescript')

function load(file,overrides={}) {
  const code=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText
  const exported={}
  const localRequire=name=>name in overrides ? overrides[name] : name.startsWith('.') ? load(path.resolve(path.dirname(file),name),overrides) : require(name)
  vm.runInNewContext(code,{exports:exported,require:localRequire,Error,Buffer,structuredClone,URL,AbortSignal,fetch:overrides.fetch||fetch,process:{env:overrides.env||{}}})
  return exported
}
const {validatePersonal,validateAcademic}=load('src/lib/registration.ts')
const email='2020-000001@rtu.edu.ph'
const personal={lastName:'Dela Cruz',firstName:'Ana',middleName:'',suffix:'',studentNumber:'2020-000001'}
const academic={schoolYearSemester:'2026-1S',courseNumber:'ICS-01',section:'ICS-01-101A',totalUnits:'3',subjects:[{code:'TEST101',description:'Synthetic test subject',units:'3',section:'ICS-01-101A',schedule:'M 07:30a - 09:00a',classroom:'N/A'}]}
test('separate names preserve accents, optional fields, and identity binding',()=>{
  assert.equal(validatePersonal(personal,email).valid,true)
  assert.equal(validatePersonal({...personal,middleName:'  ',suffix:' III '},email).value.suffix,'III')
  for(const change of [{lastName:''},{firstName:'<script>'},{middleName:'A\u202e'},{suffix:'A'.repeat(21)},{studentNumber:'2020-000002'}])assert.equal(validatePersonal({...personal,...change},email).valid,false)
})
test('academic review validates all rows, units, and control characters',()=>{
  assert.equal(validateAcademic(academic).subjects[0].schedule,academic.subjects[0].schedule)
  for(const change of [{totalUnits:'4'},{totalUnits:'-3'},{subjects:[]},{schoolYearSemester:''},{section:'<script>'},{subjects:[{...academic.subjects[0],schedule:'A\u0000'}]}])assert.throws(()=>validateAcademic({...academic,...change}))
  assert.throws(()=>validateAcademic({...academic,totalUnits:'4'}),/add up to 3\.00.*entered total is 4\.00/)
  assert.throws(()=>validateAcademic({...academic,subjects:[{...academic.subjects[0],units:''}]}),/Subject 1 \(TEST101\) needs valid units/)
})
function server(options={}){
  const calls=[]
  const user={id:'00000000-0000-4000-8000-000000000001',email,email_confirmed_at:'2026-01-01',identities:[{provider:'google'}],user_metadata:{role:'ADMIN'}}
  const application=options.application||null
  const database={auth:{getUser:async token=>{calls.push(['auth',token]);return {data:{user:options.invalidSession ? null:user},error:options.invalidSession ? {}:null}}},from(table){const query={select(){return query},eq(){return query},order(){return query},range(){return query},update(value){calls.push(['update',table,value]);return query},async maybeSingle(){return {data:table==='users' ? options.account||null:table==='registration_applications' ? application:null,error:options.schemaError && table!=='users' ? {}:null}},async single(){return {data:table==='registration_applications' ? {...application,document_path:'private/test.png'}:{id:'test'},error:null}}};return query},rpc:async(name,args)=>{calls.push(['rpc',name,args]);return {data:options.rpcData??true,error:options.rpcError||null}},storage:{from(){return {upload:async (path,_bytes,metadata)=>{calls.push(['upload',path,metadata]);return {error:options.uploadError||null}},remove:async paths=>{calls.push(['remove',paths]);return {error:null}},download:async path=>{calls.push(['download',path]);return options.documentAvailable?{data:new Blob([options.documentBytes??'original']),error:null}:{data:null,error:{}}}}}}}
  const env={SUPABASE_URL:'https://crzgazzspwarsbjvtfsl.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-server-key',...options.env}
  const {default:handler}=load('api/registration.ts',{'@supabase/supabase-js':{createClient:()=>database},env,fetch:options.fetch})
  async function request(action,headers={}){
    const request={method:action ? 'POST':'GET',headers:{authorization:'Bearer synthetic-token','content-type':'application/json',...headers},body:action}
    let result
    const responseHeaders={}
    const response={statusCode:200,setHeader(name,value){responseHeaders[name]=value},end(value){result={status:this.statusCode,body:Buffer.isBuffer(value)?value:JSON.parse(value),headers:responseHeaders}}}
    await handler(request,response)
    return result
  }
  return {request,calls}
}
test('API verifies session with Auth and ignores client metadata claiming ADMIN',async()=>{
  const api=server()
  assert.equal((await api.request({action:'queue',status:'pending',offset:0})).status,403)
  assert.deepEqual(api.calls,[['auth','synthetic-token']])
  assert.equal((await server({invalidSession:true}).request()).status,401)
  assert.equal((await server().request(undefined,{authorization:''})).status,401)
})
test('API rejects another project and missing schema without reporting successful registration',async()=>{
  const api=server({env:{SUPABASE_URL:'https://other.invalid'}})
  assert.equal((await api.request()).status,503)
  assert.equal(api.calls.length,0)
  assert.equal((await server({schemaError:true}).request()).status,503)
})
test('approved application also requires an ACTIVE persisted account',async()=>{
  const application={status:'approved',personal,academic}
  assert.equal((await server({application:{...application},account:{role:'STUDENT',status:'RESTRICTED'}}).request()).body.application.status,'deactivated')
  assert.equal((await server({application:{...application},account:{role:'STUDENT',status:'ACTIVE'}}).request()).body.application.status,'approved')
})
test('removed document-processing actions cannot create or submit applications',async()=>{
 const api=server()
 for(const action of ['screen','submit','submit-manual'])assert.equal((await api.request({action,personal,academic,confirmed:true})).status,409)
 assert.equal(api.calls.filter(call=>['rpc','update','remove'].includes(call[0])).length,0)
})
test('administrator approval requires an accessible original document',async()=>{
  const api=server({account:{role:'ADMIN',status:'ACTIVE'},application:{status:'pending'}})
  const result=await api.request({action:'review',id:'00000000-0000-4000-8000-000000000002',version:1,decision:'approved'})
  assert.equal(result.status,503)
  assert.equal(api.calls.filter(call=>call[0]==='rpc').length,0)
})

test('only administrators can read the original pending photo for the current application version',async()=>{
  const input={action:'read-original',id:'00000000-0000-4000-8000-000000000002',version:1}
  const documentBytes=Buffer.from([255,216,255,224,255,217])
  const application={status:'pending',version:1}
  assert.equal((await server({application,documentAvailable:true,documentBytes}).request(input)).status,403)
  const api=server({account:{role:'ADMIN',status:'ACTIVE'},application,documentAvailable:true,documentBytes})
  assert.equal((await api.request({...input,version:0})).status,409)
  assert.equal(api.calls.some(call=>call[0]==='download'),false)
  const result=await api.request(input)
  assert.equal(result.status,200)
  assert.equal(result.headers['Cache-Control'],'no-store, private')
  assert.equal(result.headers['Content-Type'],'image/jpeg')
  assert.deepEqual(result.body,documentBytes)
  assert.equal(api.calls.some(call=>call[0]==='rpc'),false)
})

const submissionId='00000000-0000-4000-8000-000000000003'
const submission={action:'submit-for-review',submissionId,personal,photo:Buffer.from([255,216,255,224,255,217]).toString('base64')}
test('signed-in RTU student submits a private photo for pending manual review',async()=>{
  const api=server()
  const result=await api.request({...submission,academic:{subjects:[]},status:'approved'})
  assert.equal(result.status,200)
  assert.equal(result.body.status,'pending')
  const [,path,metadata]=api.calls.find(call=>call[0]==='upload')
  assert.match(path,/^00000000-0000-4000-8000-000000000001\/manual\/[0-9a-f-]{36}\.jpg$/)
  assert.equal(metadata.contentType,'image/jpeg')
  assert.equal(metadata.upsert,false)
  const [,rpc,args]=api.calls.find(call=>call[0]==='rpc')
  assert.equal(rpc,'registration_submit_manual')
  assert.equal(args.p_submission,submissionId)
  assert.equal(args.p_path,path)
  assert.equal(args.p_personal.studentNumber,personal.studentNumber)
  assert.equal(args.p_academic,undefined)
})

test('application retries are idempotent and only rejected applicants can submit again',async()=>{
  const pending={status:'pending',manual_submission_id:submissionId}
  const duplicate=server({application:pending})
  assert.equal((await duplicate.request(submission)).body.status,'pending')
  assert.equal(duplicate.calls.length,1)
  const next={...submission,submissionId:'00000000-0000-4000-8000-000000000004'}
  assert.equal((await duplicate.request(next)).status,409)
  assert.equal((await server({application:{...pending,status:'rejected'}}).request(next)).body.status,'pending')
  for(const role of ['STUDENT','ADMIN'])
    assert.equal((await server({account:{role,status:'ACTIVE'}}).request(submission)).status,403)
})

test('invalid or failed uploads cannot create an application',async()=>{
  const api=server({uploadError:{}})
  assert.equal((await api.request({...submission,personal:{...personal,studentNumber:'2020-000002'}})).status,400)
  assert.equal((await api.request({...submission,photo:Buffer.from('<html>').toString('base64')})).status,400)
  assert.equal((await api.request({...submission,photo:'A'.repeat(4194308)})).status,413)
  assert.equal((await api.request(submission)).status,503)
  assert.equal(api.calls.filter(call=>call[0]==='upload').length,1)
  assert.equal(api.calls.some(call=>call[0]==='rpc'),false)
  const unavailable=server({schemaError:true})
  assert.equal((await unavailable.request(submission)).status,503)
  assert.equal(unavailable.calls.some(call=>call[0]==='upload'),false)
})

test('a concurrent duplicate discards its own upload, while ambiguous failures preserve possible evidence',async()=>{
  const concurrent=server({rpcData:false})
  assert.equal((await concurrent.request(submission)).body.status,'pending')
  assert.equal(concurrent.calls.find(call=>call[0]==='remove')[1][0],concurrent.calls.find(call=>call[0]==='upload')[1])
  const rejected=server({rpcError:{code:'P0001'}})
  assert.equal((await rejected.request(submission)).status,409)
  assert.ok(rejected.calls.some(call=>call[0]==='remove'))
  const ambiguous=server({rpcError:{code:''}})
  assert.equal((await ambiguous.request(submission)).status,503)
  assert.equal(ambiguous.calls.some(call=>call[0]==='remove'),false)
})

test('manual approval requires the printed identity, program and complete academic data',async()=>{
  const api=server({account:{role:'ADMIN',status:'ACTIVE'},application:{status:'pending',personal,manual_submission_id:submissionId},documentAvailable:true})
  const review={action:'review',id:'00000000-0000-4000-8000-000000000002',version:1,decision:'approved',corStudentNumber:personal.studentNumber,corProgramCode:'BSINFOTECH',academic,confirmedAgainstForm:true}
  assert.equal((await api.request({...review,confirmedAgainstForm:false})).status,400)
  assert.equal((await api.request({...review,corStudentNumber:'2020-111111'})).status,400)
  assert.equal((await api.request({...review,corProgramCode:'OTHER'})).status,400)
  assert.equal((await api.request({...review,academic:{...academic,subjects:[]}})).status,400)
  assert.equal(api.calls.some(call=>call[0]==='rpc'),false)
  assert.equal((await api.request(review)).status,200)
  const [,name,args]=api.calls.find(call=>call[0]==='rpc')
  assert.equal(name,'registration_review')
  assert.equal(args.p_evidence.programCode,'BSINFOTECH')
  assert.equal(args.p_academic.subjects[0].code,'TEST101')
})
