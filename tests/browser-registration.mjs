// Local browser integration using synthetic data and an explicitly mocked API.
// Requires Vite at ICS_TEST_ORIGIN and an existing Chrome CDP port (9228).
import assert from 'node:assert/strict'
import {writeFile,mkdir} from 'node:fs/promises'

const origin=process.env.ICS_TEST_ORIGIN || 'http://127.0.0.1:5179'
const tabs=await (await fetch('http://127.0.0.1:9228/json')).json()
const tab=tabs.find(value=>value.type==='page')
const socket=new WebSocket(tab.webSocketDebuggerUrl)
await new Promise(resolve=>socket.addEventListener('open',resolve,{once:true}))
let sequence=0
const pending=new Map()
const browserErrors=[]
const scanRequests=[]
let scanning=false
socket.addEventListener('message',event=>{const value=JSON.parse(event.data);if(value.id){const item=pending.get(value.id);pending.delete(value.id);if(value.error)item.reject(value.error);else item.resolve(value.result)}})
socket.addEventListener('message',event=>{const value=JSON.parse(event.data);if(scanning && value.method==='Network.requestWillBeSent')scanRequests.push(value.params.request);if(value.method==='Runtime.exceptionThrown')browserErrors.push(value.params.exceptionDetails.exception?.description || value.params.exceptionDetails.text)})
function call(method,params={}){return new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});socket.send(JSON.stringify({id,method,params}))})}
async function evaluate(expression){const value=await call('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(value.exceptionDetails)throw new Error(value.exceptionDetails.text+': '+value.exceptionDetails.exception?.description);return value.result.value}
async function until(expression,attempts=100){for(let i=0;i<attempts;i++){if(await evaluate(`Boolean(${expression})`))return;await new Promise(resolve=>setTimeout(resolve,100))}throw new Error('Timed out: '+expression)}
const click=selector=>evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`)
try {
  await call('Page.enable');await call('Network.enable');await call('Runtime.enable');await call('Page.bringToFront');await call('Emulation.setFocusEmulationEnabled',{enabled:true})
  await call('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]})
  await call('Page.navigate',{url:origin+'/preview/onboarding'})
  await until('document.querySelector(".scanner-workspace input[type=file]") && !document.getElementById("boot-splash")',300)
  await evaluate(`(async()=>{
    // Reuse the exact dependency URLs loaded by Vite, including their version
    // queries, so the harness cannot create a second React dispatcher.
    const dependency=name=>performance.getEntriesByType('resource').map(item=>item.name).find(url=>new URL(url).pathname.endsWith('/'+name));
    const reactModule=await import(dependency('react.js'));const React=reactModule.default || reactModule;
    const domModule=await import(dependency('react-dom_client.js'));const {createRoot}=domModule.default || domModule;
    const {Onboarding,Verification}=await import('/src/pages/ApplicantScreens.tsx');
    const {ApplicantLayout}=await import('/src/components/ApplicantLayout.tsx');
    document.getElementById('root').remove();
    const host=document.createElement('div');document.body.append(host);
    const root=createRoot(host);
    const personal={lastName:'Dela Cruz',firstName:'Ana',middleName:'',suffix:'',studentNumber:'2020-000001'};
    const academic={schoolYearSemester:'2026-1S',courseNumber:'ICS-01',section:'ICS-01-101A',totalUnits:'3',subjects:[{code:'TEST101',description:'Synthetic test subject',units:'3',section:'ICS-01-101A',schedule:'M 07:30a - 09:00a',classroom:'N/A'}]};
    const auth={session:{access_token:'synthetic-local-token',user:{id:'synthetic-user',email:'2020-000001@rtu.edu.ph'}},loading:false,configured:true,action:null,message:'',signOut(){}};
    const registration={data:{role:'STUDENT',application:null},loading:false,error:'',refresh(){}};
    const browserFetch=window.fetch;
    window.fetch=(url,options)=>url==='/api/registration'
      ? Promise.resolve(new Response(JSON.stringify({error:'Unexpected registration request in browser test.'}),{status:400}))
      : browserFetch(url,options);
    const showOnboarding=()=>root.render(React.createElement(ApplicantLayout,{auth,path:'/onboarding',preview:false},React.createElement(Onboarding,{auth,registration,preview:false})));
    window.__registrationTest={root,React,Verification,ApplicantLayout,auth,registration,personal,academic,requests:[],showOnboarding};
    showOnboarding();
  })()`)
  await until('document.querySelector(".scanner-workspace input[type=file]")')
  assert.equal(await evaluate('document.querySelector("h1").textContent'),'Scan your registration form')
  assert.equal(await evaluate('Boolean(document.querySelector(".applicant-navigation, .registration-panel form"))'),false)
  assert.doesNotMatch(await evaluate('document.querySelector(".applicant-main").innerText'),/Personal details|Switch Google account|Continue to scanner|BSINFOTECH/)
  await mkdir('output/registration',{recursive:true})
  for(const width of [320,768,1440]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<700})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true)
    const screenshot=await call('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})
    await writeFile(`output/registration/scanner-${width}.png`,Buffer.from(screenshot.data,'base64'))
  }
  async function selectPhoto(fullForm, studentNumber='2020-000001', program='BSINFOTECH:Bachelor of Science in Information Technology'){
    const previous=await evaluate('document.querySelector(".scanner-stage img")?.getAttribute("src") ?? ""')
    await evaluate(`(async()=>{
      const canvas=document.createElement('canvas');canvas.width=1500;canvas.height=1700;
      const context=canvas.getContext('2d');context.fillStyle='white';context.fillRect(0,0,1500,1700);
      context.fillStyle='black';context.font='25px sans-serif';
      const row=(y,entries)=>entries.forEach(([x,text])=>context.fillText(text,x,y));
      if(${fullForm}){
        context.font='bold 36px sans-serif';row(90,[[330,'RIZAL TECHNOLOGICAL UNIVERSITY']]);
        context.font='30px sans-serif';row(135,[[400,'REGISTRATION/ASSESSMENT FORM']]);
        context.font='25px sans-serif';
        row(216,[[95,'Student Number'],[405,${JSON.stringify(studentNumber)}],[920,'School Year-Semester'],[1240,new Date().getFullYear()+'-1S']]);
        row(260,[[95,'Student Name'],[405,'CRUZ, ALEX A.'],[920,'Total No. of Units'],[1240,'24.00']]);
        row(305,[[95,'Gender'],[405,'Female']]);
        row(350,[[95,'Course Number'],[405,'ICS-01']]);
        row(395,[[95,'Course Code: Description'],[465,${JSON.stringify(program)}]]);
        row(475,[[95,'Subject Code'],[285,'Subject Description'],[695,'Unit(s)'],[820,'Section Code'],[1030,'Schedule'],[1280,'Classroom']]);
        const units=[3,1,2,1,2,3,3,2,1,3,3];
        units.forEach((count,index)=>row(index ? 570+index*43 : 525,[
          [95,'TEST'+(101+index)],[285,'Synthetic subject '+(index+1)],[695,count.toFixed(2)],[820,'ICS-01-501A'],
          [1030,index===9 ? 'N/A N/A - N/A' : index===8 ? 'U 10:00a - 01:00p' : index===4 ? 'W 1230p - 330p' : index===2 ? 'M 07:30 - 09:00a' : 'M 07:30a - 09:00a'],[1280,index===9 ? 'N/A' : 'E206'],
        ]));
        row(569,[[1030,'H 07:30a - 09:00a'],[1280,'N/A']]);
        row(1080,[[95,'Miscellaneous Fee'],[605,'Assessment Details']]);
        row(1123,[[95,'TEST999'],[285,'Excluded footer entry'],[695,'3.00'],[820,'ICS-01-501A']]);
      }
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      if(${fullForm} && ${JSON.stringify(studentNumber)}==='2020-000001' && ${JSON.stringify(program)}.startsWith('BSINFOTECH'))window.__registrationTest.reviewPhoto=blob;
      const input=document.querySelector('input[type=file]:not([capture])');const selection=new DataTransfer();
      selection.items.add(new File([blob],'synthetic.png',{type:'image/png'}));
      input.files=selection.files;input.dispatchEvent(new Event('change',{bubbles:true}));
    })()`)
    await until(`document.querySelector(".scanner-stage img")?.naturalWidth===1500 && document.querySelector(".scanner-stage img").getAttribute("src")!==${JSON.stringify(previous)} && !document.querySelector(".scanner-toolbar .primary-button").disabled`)
  }
  await selectPhoto(false)
  await until('document.querySelector(".scanner-stage img")?.naturalWidth === 1500')
  await until('document.activeElement === document.querySelector(".scanner-toolbar > .primary-button")')
  const originalPreview=await evaluate('document.querySelector(".scanner-stage img").src')
  assert.match(originalPreview,/^blob:/)
  for(const width of [320,1440]){
    await call('Emulation.setDeviceMetricsOverride',{width,height:1000,deviceScaleFactor:1,mobile:width<700})
    assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true)
  }
  scanning=true
  await click('.scanner-toolbar > .primary-button')
  await until('document.querySelector(".scanner-workspace [role=alert]")?.textContent.includes("Image too blurry")')
  assert.equal(scanRequests.some(request=>request.method!=='GET'||request.hasPostData),false)
  await until('document.activeElement.textContent.trim() === "Retry scan" && document.querySelector(".scanner-stage img")')
  assert.equal(await evaluate(`fetch(${JSON.stringify(originalPreview)}).then(response=>response.ok,()=>false)`),true)
  if(process.env.ICS_TEST_OCR==='1'){
    await evaluate(`(()=>{
      const context=CanvasRenderingContext2D.prototype;
      const drawImage=context.drawImage;
      const test=window.__registrationTest;
      test.scanCrops=[];
      context.drawImage=function(source,...args){
        if(source instanceof ImageBitmap && args.length===8) test.scanCrops.push(args.slice(0,4));
        return drawImage.call(this,source,...args);
      };
      test.restoreDrawImage=()=>{context.drawImage=drawImage};
    })()`)
    await selectPhoto(true)
    await click('.scanner-toolbar > .primary-button')
    await until('document.querySelector(".scanner-progress [role=progressbar]")')
    assert.equal(await evaluate('document.querySelector(".scanner-progress h3").textContent'),'Scanning registration form')
    assert.equal(await evaluate('Boolean(document.querySelector(".registration-panel .scanner-toolbar"))'),false)
    assert.equal(await evaluate('document.querySelector("[role=progressbar]").hasAttribute("aria-valuenow")'),false)
    await until('document.querySelector("#scan-result, .registration-panel [role=alert]")',3600)
    assert.equal(await evaluate('document.querySelector("#scan-result")?.textContent'),'Cruz, Alex A.',await evaluate('document.querySelector(".registration-panel").innerText'))
    assert.match(await evaluate('document.querySelector(".scanner-number").innerText'),/2020-000001[\s\S]*Matches your RTU email/)
    assert.equal(await evaluate('document.querySelectorAll(".scanner-subject").length'),11)
    assert.equal(await evaluate('document.querySelectorAll(".scanner-subject details").length'),0)
    assert.equal(await evaluate('document.querySelectorAll(".scanner-subject:first-child .scanner-meeting").length'),2)
    assert.deepEqual(await evaluate('Array.from(document.querySelectorAll(".scanner-subject:first-child .scanner-meeting span[aria-hidden=true]"), span => span.textContent)'), ['M 7:30a - 9:00a', 'H 7:30a - 9:00a'])
    assert.doesNotMatch(await evaluate('document.querySelector(".scanner-subject:first-child").innerText'),/N\/A/)
    assert.match(await evaluate('document.querySelector(".scanner-subjects").innerText'),/U 10:00a - 1:00p/)
    assert.match(await evaluate('document.querySelector(".scanner-subject:nth-child(5)").innerText'),/W 12:30p - 3:30p/)
    assert.match(await evaluate('document.querySelector(".scanner-subject:nth-child(3)").innerText'),/Schedule needs review|Schedule readings disagree/)
    assert.match(await evaluate('document.querySelector(".scanner-warnings").innerText'),/Some schedules need review/)
    const details = await evaluate('Object.fromEntries(Array.from(document.querySelectorAll(".scanner-summary > div"), entry => [entry.querySelector("dt").textContent, entry.querySelector("dd").textContent]))')
    assert.equal(details['School year'],String(new Date().getFullYear()))
    assert.equal(details.Semester,'First semester')
    assert.equal(details['Total units'],'24.00')
    assert.equal(details['Block section'],'ICS-01-501A')
    const resultsBody='document.querySelector(".scanner-results-body")'
    for(const width of [320,390,768,1440]){
      await call('Emulation.setDeviceMetricsOverride',{width,height:width<700 ? 780 : 1000,deviceScaleFactor:1,mobile:width<700})
      assert.equal(await evaluate('document.documentElement.scrollWidth<=window.innerWidth'),true)
      assert.equal(await evaluate(`${resultsBody}.scrollWidth<=${resultsBody}.clientWidth`),true)
      assert.equal(await evaluate(`${resultsBody}.scrollHeight>${resultsBody}.clientHeight`),true)
      const screenshot=await call('Page.captureScreenshot',{format:'png'})
      await writeFile(`output/registration/scan-results-${width}.png`,Buffer.from(screenshot.data,'base64'))
    }
    await evaluate(`${resultsBody}.focus({preventScroll:true})`)
    await call('Input.dispatchKeyEvent',{type:'rawKeyDown',key:'End',code:'End',windowsVirtualKeyCode:35})
    await call('Input.dispatchKeyEvent',{type:'keyUp',key:'End',code:'End',windowsVirtualKeyCode:35})
    await until(`${resultsBody}.scrollTop>=${resultsBody}.scrollHeight-${resultsBody}.clientHeight-1`)
    await evaluate(`${resultsBody}.scrollTop=0`)
    const identityCrop=[0,0,840,408]
    const scanCrops = await evaluate('window.__registrationTest.scanCrops')
    assert.deepEqual(scanCrops.slice(0, 3),[identityCrop,[0,0,1500,850],[0,0,1500,1700]])
    assert.ok(scanCrops.slice(3).some(([, , width, height]) => width < 1500 && height < 1700))
    await click('.scanner-result-actions > button:first-child')
    await until('document.querySelector(".scanner-form-dialog[open] img")?.naturalWidth === 1500')
    await click('.scanner-form-dialog[open] button[type=submit], .scanner-form-dialog[open] button:not([type])')
    await until('!document.querySelector(".scanner-form-dialog[open]") && document.activeElement.textContent === "View form"')
    await click('.scanner-result-actions > button:nth-of-type(2)')
    await until('document.querySelector("#scan-result").textContent === "Edit scan details"')
    const editableName='Array.from(document.querySelectorAll(".scanner-edit-field")).find(label=>label.firstChild.textContent === "Full name").querySelector("input")'
    const toggleEditing=()=>click('.scanner-result-actions > button:nth-of-type(2)')
    const scheduleInput=subject=>`document.querySelector(".scanner-subject:nth-child(${subject}) fieldset:nth-child(2) input")`
    const unreadableMeeting='document.querySelector(".scanner-subject:nth-child(3) .scanner-meeting")'
    const updateField=async (input,text)=>{
      await evaluate(`(()=>{const input=${input};if(input.readOnly)input.parentElement.querySelector("button").click()})()`)
      await until(`!${input}.readOnly`)
      await evaluate(`(()=>{const input=${input};input.focus();input.setSelectionRange(0,input.value.length)})()`)
      await call('Input.insertText',{text})
      await until(`${input}.value===${JSON.stringify(text)}`)
    }
    assert.equal(await evaluate(`${scheduleInput(3)}.getAttribute("aria-invalid")`),'true')
    await updateField(editableName,'Cruz, Alex B.')
    await updateField(scheduleInput(1),'Monday 7:30 AM – 9:00 AM')
    await updateField(scheduleInput(3),'Monday 7:30 AM – 9:00 AM')
    assert.equal(await evaluate(`${scheduleInput(1)}.getAttribute("aria-invalid")`),null)
    await toggleEditing()
    await until('document.querySelector("#scan-result").textContent === "Cruz, Alex B."')
    assert.doesNotMatch(await evaluate('document.querySelector(".scanner-subject:first-child").innerText'),/Check.*schedule|Schedule unreadable/)
    assert.match(await evaluate(`${unreadableMeeting}.innerText`),/Schedule needs review|Schedule readings disagree/)
    await toggleEditing()
    const confirmation='.scanner-subject:nth-child(3) .scanner-edit-confirmation input'
    await until(`document.querySelector(${JSON.stringify(confirmation)})`)
    await click(confirmation)
    await until(`${scheduleInput(3)}.getAttribute("aria-invalid")===null`)
    await toggleEditing()
    await until(`${unreadableMeeting} && !${unreadableMeeting}.querySelector(".scanner-review-note")`)
    assert.equal(await evaluate(`${unreadableMeeting}.querySelector('span[aria-hidden=true]').textContent`),'M 7:30a - 9:00a')
    await toggleEditing()
    await until(scheduleInput(3))
    await updateField(scheduleInput(3),'Monday 8:30 AM – 9:00 AM')
    assert.equal(await evaluate(`document.querySelector(${JSON.stringify(confirmation)}).checked`),false)
    await toggleEditing()
    await until(`${unreadableMeeting}?.querySelector(".scanner-review-note")`)
    assert.equal(scanRequests.some(request=>request.method!=='GET'||request.hasPostData),false)
    scanning=false
    await evaluate(`(()=>{
      const t=window.__registrationTest; const originalFetch=window.fetch;
      t.submissions=[];
      t.registration.refresh=()=>t.root.render(t.React.createElement(t.ApplicantLayout,{auth:t.auth,path:'/verification',preview:false},t.React.createElement(t.Verification,{auth:t.auth,preview:false,registration:{...t.registration,data:{...t.registration.data,application:t.submittedApplication}}})));
      window.fetch=async(url,options)=>{
        if(url!=='/api/registration')return originalFetch(url,options);
        if(options.method==='GET')return new Response(JSON.stringify({role:'STUDENT',application:null}),{status:200});
        const {action,submissionId,personal,photo,academic}=JSON.parse(options.body);
        t.submissions.push({action,submissionId,personal,hasPhoto:photo.startsWith('/9j/'),sentAcademic:academic!==undefined});
        if(t.submissions.length===1)return new Response(JSON.stringify({error:'The photo could not be uploaded. Try submitting again.'}),{status:503});
        t.submittedApplication={status:'pending',personal,submitted_at:new Date().toISOString()};
        return new Response(JSON.stringify({status:'pending'}),{status:200});
      };
      t.restoreFetch=()=>{window.fetch=originalFetch};
    })()`)
    await click('.scanner-submit-actions .primary-button')
    await until('document.querySelector("dialog[open] #registration-submit-title")')
    assert.equal(await evaluate('document.querySelector("dialog[open] input").value'),'Cruz')
    await evaluate('document.querySelector("dialog[open] input[type=checkbox]")?.click()')
    await click('dialog[open] button[type=submit]')
    await until('document.querySelector("dialog[open] [role=alert]")?.textContent.includes("could not be uploaded")')
    assert.equal(await evaluate('Boolean(document.querySelector(".registration-status--pending"))'),false)
    await click('dialog[open] .scanner-toolbar .primary-button')
    await until('document.querySelector("dialog[open] button[type=submit]")?.textContent==="Retry submission"')
    await click('dialog[open] button[type=submit]')
    await until('document.querySelector(".registration-status--pending")')
    assert.equal(await evaluate('location.pathname'),'/verification')
    assert.equal(await evaluate('Boolean(document.querySelector(\'a[href="/dashboard"]\'))'),false)
    const submissions=await evaluate('window.__registrationTest.submissions')
    assert.equal(submissions.length,2)
    assert.deepEqual(submissions[0],submissions[1])
    assert.equal(submissions[0].action,'submit-for-review')
    assert.equal(submissions[0].personal.studentNumber,'2020-000001')
    assert.equal(submissions[0].hasPhoto,true)
    assert.equal(submissions[0].sentAcademic,false)
    await evaluate('window.__registrationTest.restoreFetch();window.__registrationTest.showOnboarding()')
    await until('document.querySelector(".scanner-workspace input[type=file]")')
    scanning=true
    await evaluate('window.__registrationTest.scanCrops=[]')
    await selectPhoto(true,'2020-000002')
    await click('.scanner-toolbar > .primary-button')
    await until('document.querySelector(".scanner-workspace [role=alert]")?.textContent.includes("does not match the institutional email")',1800)
    assert.equal(await evaluate('Boolean(document.querySelector("#scan-result, .scanner-subject, .scanner-submit-actions"))'),false)
    await until('document.activeElement.textContent.trim() === "Retry scan"')
    assert.deepEqual(await evaluate('window.__registrationTest.scanCrops'),[identityCrop])
    await selectPhoto(true,'2020-000001','BSCS:Bachelor of Science in Computer Science')
    await click('.scanner-toolbar > .primary-button')
    await until('document.querySelector(".scanner-results [role=alert]")?.textContent.includes("before submitting")',1800)
    assert.match(await evaluate('document.querySelector(".scanner-warnings").innerText'),/does not show the BSINFOTECH program code/)
    assert.equal(await evaluate('Boolean(document.querySelector(".scanner-submit-actions"))'),false)
    await evaluate('window.__registrationTest.restoreDrawImage()')
    assert.equal(scanRequests.some(request=>/00000[12]|CRUZ|ALEX|SYNTHETIC\.PNG|TEST10[1-9]/i.test(request.url)),false)
    assert.equal(scanRequests.some(request=>request.method!=='GET'||request.hasPostData),false)
  }
  scanning=false
  for(const status of ['pending','approved','rejected','deactivated']){
    await evaluate(`(()=>{const t=window.__registrationTest;t.root.render(t.React.createElement(t.ApplicantLayout,{auth:t.auth,path:'/verification',preview:false},t.React.createElement(t.Verification,{auth:t.auth,preview:false,registration:{...t.registration,data:{...t.registration.data,application:{id:'synthetic',status:'${status}',version:1,personal:t.personal,academic:t.academic,original:{},submitted_at:'2026-01-01',reviewed_at:null,review_reason:'Synthetic review reason'}}}})))})()`)
    await until(`document.querySelector('.registration-status--${status}')`)
    assert.equal(await evaluate('Boolean(document.querySelector(".applicant-navigation"))'),false)
    assert.equal(await evaluate(`Boolean(document.querySelector('a[href="/dashboard"]'))`),status==='approved')
  }
  await evaluate(`(async()=>{
    const t=window.__registrationTest;const {default:RegistrationReview}=await import('/src/pages/RegistrationReview.tsx');
    const application={id:'00000000-0000-4000-8000-000000000002',manual_submission_id:'00000000-0000-4000-8000-000000000003',status:'pending',version:1,personal:t.personal,academic:{subjects:[]},original:{},submitted_at:'2026-01-01',reviewed_at:null,review_reason:null};
    const documentUrl='https://example.invalid/original-registration.png';
    const previousFetch=window.fetch;
    window.fetch=async(url,options)=>{
      if(url!=='/api/registration')return previousFetch(url,options);
      const input=JSON.parse(options.body);t.requests.push(input);
      if(input.action==='read-original')return t.readOriginal && t.reviewPhoto ? new Response(t.reviewPhoto) : new Response(null,{status:404});
      if(input.action==='queue')return new Response(JSON.stringify({applications:t.adminApproved ? []:[application],more:false}),{status:200});
      if(input.action==='detail')return new Response(JSON.stringify({application,documentUrl}),{status:200});
      if(input.decision==='rejected')return new Response(JSON.stringify({error:'The application changed. Reload it before reviewing again.'}),{status:409});
      t.adminApproved=true;return new Response(JSON.stringify({application:{...application,status:'approved',version:2}}),{status:200});
    };
    const renderReview=()=>t.root.render(t.React.createElement(t.ApplicantLayout,{auth:t.auth,path:'/admin/registrations',preview:false},
      t.React.createElement(RegistrationReview,{auth:t.auth,requestedId:new URLSearchParams(location.search).get('application')})));
    history.replaceState(null,'','/admin/registrations');
    window.addEventListener('popstate',renderReview);
    renderReview();
  })()`)
  await until('document.querySelector(".registration-review-list button")')
  await click('.registration-review-list button')
  await until('document.querySelector(".registration-panel button") && Array.from(document.querySelectorAll(".registration-panel [role=status]")).some(item=>item.textContent.includes("could not be read automatically"))')
  const approveButton='document.querySelector(".registration-panel > .registration-actions .primary-button")'
  assert.equal(await evaluate(`${approveButton}?.textContent`),'Approve student account')
  assert.equal(await evaluate(`${approveButton}.disabled`),true)
  assert.match(await evaluate(`document.getElementById(${approveButton}.getAttribute('aria-describedby')).textContent`),/The student number on the COR is missing/)
  await click('.registration-panel > .registration-actions .secondary-button')
  await until('document.querySelector("[role=alert]")?.textContent.includes("Provide a clear reason")')
  await evaluate('document.querySelector("textarea").focus()');await call('Input.insertText',{text:'Please provide a readable form.'})
  await click('.registration-panel > .registration-actions .secondary-button')
  await until('document.querySelector("[role=alert]")?.textContent.includes("application changed")')
  assert.equal(await evaluate('Boolean(document.querySelector(".registration-reason textarea"))'),true)
  const withOcr=process.env.ICS_TEST_OCR==='1'
  const readCount='window.__registrationTest.requests.filter(request=>request.action==="read-original").length'
  const retryFill='Array.from(document.querySelectorAll(".registration-panel button")).find(button=>button.textContent==="Retry auto-fill" && !button.disabled)'
  await until(retryFill)
  const priorReads=await evaluate(readCount)
  await evaluate(`window.__registrationTest.readOriginal=true;(${retryFill}).click()`)
  await until(`${readCount}>${priorReads}`)
  if(withOcr){
    await until(`document.querySelector('.registration-panel fieldset input')?.value==="2020-000001" && ${approveButton} && !${approveButton}.disabled`,1800)
    const fields=await evaluate(`Array.from(document.querySelectorAll('.registration-panel fieldset input'),input=>input.value)`)
    assert.deepEqual(fields.slice(0,6),['2020-000001','BSINFOTECH',new Date().getFullYear()+'-1S','ICS-01','ICS-01-501A','24.00'])
    assert.equal(fields[10],'M 7:30a - 9:00a')
    assert.equal(fields[12],'H 7:30a - 9:00a')
  } else {
    await until(retryFill)
    const reviewValues=['2020-000001','BSINFOTECH','2026-1S','ICS-01','ICS-01-101A','3','TEST101','Synthetic test subject','3','ICS-01-101A','M 07:30a - 09:00a','N/A']
    for(const [index,value] of reviewValues.entries()){
      await evaluate(`document.querySelectorAll('.registration-panel fieldset input')[${index}].focus()`)
      await call('Input.insertText',{text:value})
    }
  }
  await until('!document.querySelector(".registration-panel .primary-button")?.disabled && document.querySelector(".registration-panel .primary-button")')
  await click('.registration-panel .primary-button')
  await until('window.__registrationTest.adminApproved && document.querySelectorAll(".registration-review-list li").length===0')
  const decision=await evaluate('window.__registrationTest.requests.find(request=>request.decision==="approved")')
  assert.equal(decision.corProgramCode,'BSINFOTECH')
  assert.equal(decision.academic.subjects[0].code,'TEST101')
  assert.equal(decision.confirmedAgainstForm,true)
  const ocrCheck=process.env.ICS_TEST_OCR==='1' ? ', scrollable results, local OCR, and early student-number mismatch detection without a scan upload' : ''
  console.log('Browser passed: direct scanner entry, image quality gate, application status, administrator review, and responsive layouts'+ocrCheck+'. Application API was mocked.')
} catch(error) {
  console.log('Browser exceptions:',browserErrors)
  console.log('Browser diagnostic:',await evaluate('JSON.stringify({active:document.activeElement?.outerHTML.slice(0,300),values:Array.from(document.querySelectorAll("input")).map(input=>({id:input.id,value:input.value})),alerts:Array.from(document.querySelectorAll("[role=alert]")).map(item=>item.textContent)})'))
  throw error
} finally {
  await call('Emulation.setFocusEmulationEnabled',{enabled:false})
  await call('Emulation.setEmulatedMedia',{features:[]})
  await call('Page.navigate',{url:origin+'/preview/onboarding'})
  socket.close()
}
