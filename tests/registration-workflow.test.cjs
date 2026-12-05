const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const ts=require('typescript')


function load(file, overrides = {}) {
  const resolvedFile = path.resolve(file)
  const code = ts.transpileModule(fs.readFileSync(resolvedFile, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText

  const exported = {}
  const localRequire = name => {
    if (Object.prototype.hasOwnProperty.call(overrides, name)) {
      return overrides[name]
    }

    if (name.startsWith('.')) {
      const resolved = path.resolve(
        path.dirname(resolvedFile),
        name.replace(/\.js$/, '.ts')
      )
      return load(resolved, overrides)
    }

    return require(name)
  }

  vm.runInNewContext(code, {
    exports: exported,
    require: localRequire,
    Error,
    Buffer,
    structuredClone,
    URL,
    AbortSignal,
    fetch: overrides.fetch || fetch,
    process: { env: overrides.env || {} },
  })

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
  const {default:handler}=load('api/registration.ts',{'@supabase/supabase-js':{createClient:options.createClient || (()=>database)},env,fetch:options.fetch})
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
test('approved application requires a persisted ACTIVE STUDENT account',async()=>{
  const application={status:'approved',personal,academic,original:{programCode:'BSINFOTECH'}}
  for (const account of [null, {role:'STUDENT',status:'RESTRICTED'}, {role:'STUDENT',status:'DEACTIVATED'}, {role:'OTHER',status:'ACTIVE'}, {role:'ADMIN',status:'ACTIVE'}]) {
    const {body}=await server({application,account}).request()
    assert.equal(body.application.status,'deactivated')
    assert.deepEqual(body.application.personal,{studentNumber:personal.studentNumber})
    assert.equal(body.application.academic,undefined)
    assert.equal(body.application.original,undefined)
    assert.equal(body.role,account?.role==='ADMIN' ? 'ADMIN' : 'STUDENT')
  }
  const {body}=await server({application,account:{role:'STUDENT',status:'ACTIVE'}}).request()
  assert.deepEqual(body.application,application)
})

test('applicant status and rejection feedback remain available without student access', async () => {
  for (const status of ['pending', 'rejected', 'deactivated']) {
    const application = { id: 'synthetic', version: 2, status, personal, academic, original: { programCode: 'BSINFOTECH' },
      submitted_at: '2026-01-01', reviewed_at: status === 'pending' ? null : '2026-01-02',
      review_reason: status === 'rejected' ? 'Please submit a clearer registration form.' : null }
    for (const accountStatus of ['ACTIVE', 'RESTRICTED']) {
      const result = await server({ application, account: { role: 'STUDENT', status: accountStatus } }).request()
      assert.equal(result.status, 200)
      assert.deepEqual(result.body.application, {
        id: application.id, version: application.version, status, personal: { studentNumber: personal.studentNumber },
        submitted_at: application.submitted_at, reviewed_at: application.reviewed_at, review_reason: application.review_reason,
      })
    }
  }
})

function profileServer() {
  const students = ['first', 'second'].map((token, index) => {
    const id = `00000000-0000-4000-8000-00000000000${index + 1}`
    const user = {
      id, email: `2020-00000${index + 1}@rtu.edu.ph`, email_confirmed_at: '2026-01-01',
      identities: [{ provider: 'google' }], app_metadata: { provider: 'google' },
    }
    return {
      token, user, account: { role: 'STUDENT', status: 'ACTIVE' },
      application: { id: token, status: 'approved', personal: { firstName: token }, document_path: `${id}/form.jpg` },
      document: Buffer.from([0xff, 0xd8, 0xff, index, 0xff, 0xd9]),
    }
  })
  const writes = []
  const downloads = []
  let rlsUnavailable = false
  const publishableKey = 'synthetic-publishable-key'

  function createClient(_url, key, options) {
    const scoped = key === publishableKey
    if (!scoped) assert.equal(key, 'synthetic-server-key')
    const database = {
      from(table) {
        assert.equal(scoped, false, 'The student client only calls the approval predicate.')
        const filters = new Map()
        let fields
        return {
          select(columns) { fields = columns.split(','); return this },
          eq(column, value) { filters.set(column, value); return this },
          async maybeSingle() {
            assert.ok(filters.has('auth_user_id'))
            const student = students.find(candidate => candidate.user.id === filters.get('auth_user_id'))
            if (fields.includes('document_path')) {
              assert.equal(table, 'registration_applications')
              assert.deepEqual(fields, ['document_path'])
              assert.equal(filters.get('status'), 'approved')
              if (student?.application?.status !== 'approved') return { data: null }
            }
            const row = table === 'users' ? student?.account : student?.application
            return { data: row ? Object.fromEntries(fields.filter(field => field in row).map(field => [field, row[field]])) : null }
          },
        }
      },
    }
    if (scoped) return {
      ...database,
      async rpc(name) {
        assert.equal(name, 'is_approved_student')
        if (rlsUnavailable) return { error: { code: 'synthetic' } }
        const token = await options.accessToken()
        const student = students.find(candidate => candidate.token === token)
        return { data: student?.account.role === 'STUDENT' && student.account.status === 'ACTIVE' && student.application?.status === 'approved' }
      },
    }
    return {
      ...database,
      auth: {
        async getUser(token) { return { data: { user: students.find(student => student.token === token)?.user } } },
        admin: {
          async updateUserById(id, attributes) {
            writes.push({ id, attributes: structuredClone(attributes) })
            const student = students.find(candidate => candidate.user.id === id)
            Object.assign(student.user.app_metadata, attributes.app_metadata)
            return { data: { user: student.user } }
          },
        },
      },
      storage: {
        from(bucket) {
          assert.equal(bucket, 'registration-documents')
          return { async download(path) {
            downloads.push(path)
            const owner = students.find(student => student.application?.document_path === path)
            return { data: new Blob([owner?.document ?? '']) }
          } }
        },
      },
    }
  }

  const api = server({ createClient, env: { VITE_SUPABASE_PUBLISHABLE_KEY: publishableKey } })
  return {
    students, writes, downloads, setRlsUnavailable() { rlsUnavailable = true },
    request: (token, action) => api.request(action, { authorization: `Bearer ${token}` }),
  }
}

test('profile writes validate the single editable field and persist only to the authenticated owner', async () => {
  const api = profileServer()
  const [first, second] = api.students
  const edit = { action: 'update-profile', preferredName: '  Ána  ' }
  for (const changes of [{ studentNumber: '2020-000002' }, { userId: second.user.id }, { status: 'approved' }, { preferredName: '<script>' }, { preferredName: 'X'.repeat(61) }]) {
    assert.equal((await api.request(first.token, { ...edit, ...changes })).status, 400)
  }
  assert.equal(api.writes.length, 0)
  assert.deepEqual((await api.request(first.token, edit)).body, { preferredName: 'Ána' })
  assert.deepEqual(api.writes, [{ id: first.user.id, attributes: { app_metadata: { icsphere_preferred_name: 'Ána' } } }])
  assert.equal((await api.request(first.token)).body.preferredName, 'Ána')
  assert.equal((await api.request(second.token)).body.preferredName, undefined)
  assert.equal(first.user.app_metadata.provider, 'google')
  assert.deepEqual((await api.request(first.token, { ...edit, preferredName: '' })).body, { preferredName: '' })
  assert.equal((await api.request(first.token)).body.preferredName, undefined)
})

test('two approved students can only retrieve their own profile and private document', async () => {
  const api = profileServer()
  for (const [student, other] of [api.students, [...api.students].reverse()]) {
    const { body } = await api.request(student.token)
    assert.equal(body.application.id, student.application.id)
    assert.equal(body.application.document_path, undefined)
    assert.equal((await api.request(student.token, { action: 'read-own-original', id: other.application.id })).status, 400)
    assert.equal((await api.request(student.token, { action: 'read-own-original', path: other.application.document_path })).status, 400)
    const document = await api.request(student.token, { action: 'read-own-original' })
    assert.equal(document.status, 200)
    assert.deepEqual(document.body, student.document)
    assert.equal(document.headers['Content-Type'], 'image/jpeg')
    assert.equal(document.headers['Cache-Control'], 'no-store, private')
    assert.equal(document.headers['Content-Disposition'], 'attachment')
  }
  assert.deepEqual(api.downloads, api.students.map(({ application }) => application.document_path))
  const [first, second] = api.students
  first.application.document_path = second.application.document_path
  assert.equal((await api.request(first.token, { action: 'read-own-original' })).status, 404)
  first.application.document_path = `${first.user.id}/../${second.application.document_path}`
  assert.equal((await api.request(first.token, { action: 'read-own-original' })).status, 404)
  assert.equal(api.downloads.length, 2)
})

test('student document responses handle saved image and PDF formats without serving unknown content', async () => {
  const api = profileServer()
  const [student] = api.students
  student.document = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const action = { action: 'read-own-original' }
  assert.equal((await api.request(student.token, action)).headers['Content-Type'], 'image/png')
  student.document = Buffer.from('%PDF-1.7\n')
  const pdf = await api.request(student.token, action)
  assert.equal(pdf.headers['Content-Type'], 'application/pdf')
  assert.deepEqual(pdf.body, student.document)
  student.document = Buffer.from('<svg/>')
  assert.equal((await api.request(student.token, action)).status, 415)
})

test('profile actions fail closed for missing approval, wrong roles, and unavailable RLS', async () => {
  for (const status of ['pending', 'rejected', 'deactivated', null, 'wrong-role', 'inactive', 'rls-unavailable', 'signed-out']) {
    const api = profileServer()
    const [student] = api.students
    if (status === 'rls-unavailable') api.setRlsUnavailable()
    else if (status === 'wrong-role') student.account.role = 'ADMIN'
    else if (status === 'inactive') student.account.status = 'DEACTIVATED'
    else if (status === null) student.application = null
    else if (status !== 'signed-out') student.application.status = status
    const token = status === 'signed-out' ? 'unrecognized' : student.token
    for (const action of [{ action: 'read-own-original' }, { action: 'update-profile', preferredName: 'Ani' }]) {
      const expected = status === 'signed-out' ? 401 : status === 'rls-unavailable' ? 503 : 403
      assert.equal((await api.request(token, action)).status, expected, status)
    }
    assert.equal(api.downloads.length, 0)
    assert.equal(api.writes.length, 0)
  }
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
test('confirmed given names, middle name, and suffix reach the administrator application separately',async()=>{
  const api=server()
  const confirmed={...personal,firstName:'Ana María',middleName:'Santos',suffix:'III'}
  const result=await api.request({...submission,personal:confirmed})
  assert.equal(result.status,200)
  assert.equal(result.body.status,'pending')
  const [,rpc,args]=api.calls.find(call=>call[0]==='rpc')
  assert.equal(rpc,'registration_submit_manual')
  assert.deepEqual({...args.p_personal},confirmed)
})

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

test('manual approval sends the corrected schedule and classroom positions to the decision transaction', async () => {
  const api = server({ account: { role: 'ADMIN', status: 'ACTIVE' }, documentAvailable: true,
    application: { status: 'pending', version: 7, personal, manual_submission_id: submissionId } })
  const subject = { ...academic.subjects[0], schedule: 'M 7:30a - 9:00a; H 7:30a - 9:00a', classroom: 'E403; N/A' }
  const result = await api.request({
    action: 'review', id: '00000000-0000-4000-8000-000000000002', version: 7, decision: 'approved',
    corStudentNumber: personal.studentNumber, corProgramCode: 'BSINFOTECH', confirmedAgainstForm: true,
    academic: { ...academic, subjects: [subject] },
  })
  assert.equal(result.status, 200)
  const [, name, args] = api.calls.find(call => call[0] === 'rpc')
  assert.equal(name, 'registration_review')
  assert.equal(args.p_version, 7)
  assert.deepEqual({ ...args.p_academic.subjects[0] }, subject)
})
