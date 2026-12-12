let sharedWorkspace=null;
const ownedSave=save;
const ownedGo=go;
const ownedSwitch=switchPatient;

function sharedPatientWorkspace(patient){
  const info=patient.data.patientInfo||{};
  const id='shared-current';
  const records={appointments:[],meds:[],family:[],history:[],invites:[],...patient.data};
  return {...db,...records,records:{[id]:records},patients:[{...info,id,name:patient.name}],
    activePatientId:id,patient:patient.name,dob:info.dob||'',allergies:info.allergies||'',
    medicalInfo:info.medicalInfo||'',photo:info.photo||''};
}

openSharedPatient=async function(id,section='home'){
  try{
    if(sharedWorkspace)await sharedWorkspace.pending;
    const patient=await noticeApi('shared-patient?patient='+encodeURIComponent(id));
    if(!patient.editVersion)throw new Error('O servidor precisa da atualização de compartilhamento para abrir este paciente.');
    const owned=sharedWorkspace?.owned||db;
    db=sharedPatientWorkspace(patient);
    sharedWorkspace={id,owned,version:patient.editVersion,base:patient.data,pending:Promise.resolve()};
    activeSharedPatient=null;
    ownedGo(['agenda','meds','history'].includes(section)?section:'home');
  }catch(error){toast(error.message);throw error;}
};
async function exitSharedWorkspace(){
  const current=sharedWorkspace;
  if(!current)return;
  await current.pending;
  if(sharedWorkspace!==current)return;
  db=current.owned;
  sharedWorkspace=null;
}
go=function(target,...args){
  if(sharedWorkspace&&['patients','newPatient','connectPatient','familyAccess'].includes(target)){
    exitSharedWorkspace().then(()=>ownedGo(target,...args)).catch(error=>toast(error.message));
    return;
  }
  return ownedGo(target,...args);
};
switchPatient=function(id){
  if(!sharedWorkspace)return ownedSwitch(id);
  return go('patients');
};
save=function(strict=false){
  if(!sharedWorkspace)return ownedSave(strict);
  const workspace=sharedWorkspace;
  const patient=db.patients.find(p=>p.id===db.activePatientId);
  const payload=JSON.parse(JSON.stringify({...workspace.base,...snapshot(),
    patientInfo:{...workspace.base.patientInfo,dob:db.dob,allergies:db.allergies,medicalInfo:db.medicalInfo,photo:db.photo}}));
  const name=patient?.name||db.patient;
  workspace.pending=workspace.pending.then(async()=>{
    const result=await noticeApi('shared-update',{patient:workspace.id,name,data:payload,editVersion:workspace.version});
    workspace.version=result.editVersion;
  });
  workspace.pending.catch(error=>{
    if(sharedWorkspace!==workspace)return;
    if(error.status===403||error.status===409){
      db=workspace.owned;
      sharedWorkspace=null;
      ownedGo('patients');
    }
    toast('Alteração não sincronizada. '+error.message);
  });
};
const ownedFamilyInvite=familyInviteData;
familyInviteData=function(){
  return sharedWorkspace?noticeApi('share-invite?patient='+encodeURIComponent(sharedWorkspace.id)):ownedFamilyInvite();
};
const renderWorkspace=render;
render=function(){
  renderWorkspace();
  if(!sharedWorkspace||page!=='home')return;
  const main=document.querySelector('#root main');
  if(!main)return;
  const button=document.createElement('button');
  button.className='secondary';
  button.textContent='Editar paciente';
  button.addEventListener('click',editSharedPatient);
  main.prepend(button);
};
function editSharedPatient(){
  const dialog=document.createElement('dialog');
  dialog.id='companionDialog';
  dialog.setAttribute('aria-labelledby','sharedEditTitle');
  dialog.innerHTML='<h2 id="sharedEditTitle">Editar paciente</h2><form><label for="sharedName">Nome</label><input id="sharedName" required maxlength="150"><label for="sharedBirth">Nascimento</label><input id="sharedBirth" type="date"><label for="sharedAllergies">Alergias</label><textarea id="sharedAllergies"></textarea><label for="sharedInfo">Informações médicas</label><textarea id="sharedInfo"></textarea><p role="alert"></p><div class="post-actions"><button class="primary">Salvar alterações</button><button type="button" class="secondary">Cancelar</button></div></form>';
  const [name,birth,allergies,info]=dialog.querySelectorAll('input,textarea');
  [name.value,birth.value,allergies.value,info.value]=[db.patient,db.dob,db.allergies,db.medicalInfo];
  dialog.querySelector('[type=button]').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>dialog.remove());
  dialog.querySelector('form').onsubmit=async event=>{
    event.preventDefault();
    if(!name.value.trim()||!validateFormDates(event.target))return;
    const button=dialog.querySelector('button');
    button.disabled=true;
    const workspace=sharedWorkspace;
    if(!workspace){dialog.close();return;}
    const patient=db.patients[0];
    Object.assign(patient,{name:name.value.trim(),dob:birth.value,allergies:allergies.value,medicalInfo:info.value});
    Object.assign(db,{patient:patient.name,dob:patient.dob,allergies:patient.allergies,medicalInfo:patient.medicalInfo});
    save();
    try{await workspace.pending;dialog.close();render();}
    catch(error){dialog.querySelector('[role=alert]').textContent=error.message;}
    finally{button.disabled=false;}
  };
  document.body.append(dialog);
  dialog.showModal();
}
// Use the same registration fields for both the creator and linked relatives.
function addPatientEditButtons(){
  if(page!=='patients')return;
  const main=document.querySelector('#root main');
  if(!main)return;
  for(const entry of main.querySelectorAll('[data-edit-local-patient],[data-edit-linked-patient]')){
    const linked=entry.dataset.editLinkedPatient;
    const local=entry.dataset.editLocalPatient;
    const button=document.createElement('button');
    button.type='button';
    button.className='patient-edit-button';
    button.setAttribute('aria-label','Editar paciente');
    button.innerHTML='<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z"/></svg>';
    button.addEventListener('click',event=>{
      event.stopPropagation();
      openPatientRegistrationEditor(local,linked,button);
    });
    if(linked){
      const row=document.createElement('div');
      row.className='patient-edit-row';
      entry.before(row);
      row.append(entry,button);
    }else{
      const selection=entry.querySelector('.notice-open');
      const row=document.createElement('div');
      row.className='patient-edit-row';
      selection.before(row);
      row.append(selection,button);
    }
  }
}
const renderBeforePatientEditing=render;
render=function(){renderBeforePatientEditing();addPatientEditButtons();};
async function openPatientRegistrationEditor(localId,linkedId,trigger){
  trigger.disabled=true;
  try{
    if(sharedWorkspace)await sharedWorkspace.pending;
    await flushNotifications();
    if(notificationQueue.length)throw new Error('Aguarde a sincronização antes de editar.');
    const state=await noticeApi('state');
    const id=linkedId||state.patients.find(p=>p.id.slice(p.id.indexOf(':')+1)===String(localId))?.id;
    if(!id)throw new Error('Paciente indisponível.');
    const original=await noticeApi('shared-patient?patient='+encodeURIComponent(id));
    if(!original.editVersion)throw new Error('Atualize o servidor para editar este paciente.');
    const info=original.data.patientInfo||{};
    const container=document.createElement('div');
    container.innerHTML=newPatient();
    const form=container.querySelector('form');
    form.removeAttribute('data-nc-submit');
    form.removeAttribute('onsubmit');
    const dialog=document.createElement('dialog');
    dialog.id='companionDialog';
    dialog.setAttribute('aria-labelledby','patientEditTitle');
    const title=document.createElement('h2');
    title.id='patientEditTitle';title.textContent='Editar paciente';
    dialog.append(title,form);
    for(const [key,value] of Object.entries({name:original.name,dob:info.dob,allergies:info.allergies,medicalInfo:info.medicalInfo})){
      form.elements[key].value=value||'';
    }
    const hint=form.querySelector('.help');
    if(hint)hint.remove();
    const message=document.createElement('p');message.setAttribute('role','alert');
    const cancel=document.createElement('button');
    cancel.type='button';cancel.className='secondary';cancel.textContent='Cancelar';
    cancel.onclick=()=>dialog.close();
    form.append(message,cancel);
    dialog.addEventListener('close',()=>{dialog.remove();trigger.focus();});
    form.addEventListener('submit',async event=>{
      event.preventDefault();event.stopPropagation();
      if(!form.reportValidity()||!validateFormDates(form))return;
      const values=new FormData(form);
      const name=String(values.get('name')).trim();
      if(!name){message.textContent='Informe o nome.';return;}
      const dob=String(values.get('dob'));
      const today=new Date();today.setMinutes(today.getMinutes()-today.getTimezoneOffset());
      if(dob>today.toISOString().slice(0,10)){message.textContent='A data de nascimento não pode ser futura.';return;}
      const submit=form.querySelector('[type=submit]');
      submit.disabled=true;
      try{
        let photo=info.photo||'';
        const file=values.get('photo');
        if(file?.size){
          if(file.size>350000||!file.type.startsWith('image/'))throw new Error('Escolha uma foto de até 350 KB.');
          photo=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(new Error('Não foi possível ler a foto.'));reader.readAsDataURL(file);});
        }
        const patientInfo={...info,dob,allergies:String(values.get('allergies')||''),medicalInfo:String(values.get('medicalInfo')||''),photo};
        await noticeApi('shared-update',{patient:id,name,editVersion:original.editVersion,data:{...original.data,patientInfo}});
        if(linkedId){
          if(sharedWorkspace)await exitSharedWorkspace();
          activeSharedPatient=id;
          await refreshSharedPatients();
          ownedGo('patients');
        }else{
          const patient=db.patients.find(p=>String(p.id)===String(localId));
          Object.assign(patient,patientInfo,{name});
          db.activePatientId=patient.id;
          Object.assign(db,db.records[patient.id],patientInfo,{patient:name});
          db.records[patient.id]=snapshot();
          localStorage.setItem(KEY,JSON.stringify(db));
          notificationRevision=(await noticeApi('state')).revision;
          localStorage.setItem(notificationRevisionKey,String(notificationRevision));
          go('patients');
        }
        dialog.close();toast('Paciente atualizado.');
      }catch(error){message.textContent=error.message;}
      finally{submit.disabled=false;}
    });
    document.body.append(dialog);dialog.showModal();form.elements.name.focus();
  }catch(error){toast(error.message);}
  finally{trigger.disabled=false;}
}
if(typeof document!=='undefined')addPatientEditButtons();
