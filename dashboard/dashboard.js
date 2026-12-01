"use strict";
(() => {
  const $ = id => document.getElementById(id);
  // Private browsing or a local HTML preview may disable Web Storage.
  const memory = new Map();
  const storage = {getItem(key){try{return sessionStorage.getItem(key)??memory.get(key)??null;}catch{return memory.get(key)??null;}},setItem(key,value){memory.set(key,value);try{sessionStorage.setItem(key,value);}catch{}},removeItem(key){memory.delete(key);try{sessionStorage.removeItem(key);}catch{}}};
  const API = (window.TRADLINKER_API || "").replace(/\/$/, "");
  const state = {demo:false, token:storage.getItem("tradlinker.session"), data:null, groups:[], selected:null, dirty:false, busy:false};
  let modalSubmit, noticeTimer;
  const make = (tag, text, cls) => {const el=document.createElement(tag); if(text!==undefined) el.textContent=text; if(cls) el.className=cls; return el;};
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => crypto.randomUUID();
  const selected = () => state.groups.find(g=>g.key===state.selected);
  const channel = id => state.data.channels.find(c=>c.id===id);
  const normalize = value => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const matches = (value, query) => normalize(value).includes(normalize(query));
  function languageName(code) {
    const fallback = state.data?.languages?.[code] || window.TRADLINKER_LANGUAGES?.[code];
    try {return new Intl.DisplayNames(["fr"], {type:"language"}).of(code) || fallback || code;} catch {return fallback || code;}
  }
  function notify(message, error=false) {
    $("notice").textContent=message; $("notice").className=error?"error":""; $("notice").hidden=false;
    clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$("notice").hidden=true, error?10000:5000);
  }
  async function api(path, options={}) {
    const response=await fetch(API+"/dashboard/api"+path, { ...options, headers:{"Content-Type":"application/json", ...(state.token?{"Authorization":"Bearer "+state.token}:{}), ...options.headers}, credentials:"omit", cache:"no-store"});
    let result={}; try {result=await response.json();} catch {}
    if(!response.ok) {
      if(response.status===401) {state.token=null; storage.removeItem("tradlinker.session");}
      const error=new Error(typeof result.detail==="string"?result.detail:"Le serveur ne peut pas traiter la demande. Réessayez.");
      error.status=response.status; throw error;
    }
    return result;
  }
  function setBusy(busy) {
    state.busy=busy;
    $("workspace").inert=busy;
    renderSave();
  }
  function markDirty() {state.dirty=true; render();}
  function renderSave() {
    $("save").disabled=!state.dirty||state.busy; $("discard").disabled=!state.dirty||state.busy;
    $("save-status").textContent=state.busy?"Connexion au serveur…":state.dirty?"Modifications non enregistrées":"Tout est à jour";
    $("save-detail").textContent=state.demo?"Démonstration : vos essais restent dans cet onglet.":state.dirty?"Enregistrez pour appliquer ces réglages à votre serveur.":"Vos changements apparaîtront ici avant l’enregistrement.";
    document.querySelector(".savebar").classList.toggle("dirty",state.dirty);
    $("save").textContent=state.busy?"Enregistrement…":"Enregistrer les modifications";
  }
  function applyData(data) {
    state.data=data; state.groups=data.groups.map(g=>({...clone(g),key:uid()})); state.selected=state.groups[0]?.key||null; state.dirty=false;
    $("group-search").value=""; $("channel-search").value=""; render();
  }
  function render() {
    if(!state.data) return;
    const total=state.groups.reduce((n,g)=>n+Object.keys(g.channels).length,0);
    $("group-stat").textContent=state.groups.length; $("channel-stat").textContent=total;
    $("language-stat").textContent=new Set(state.groups.flatMap(g=>Object.values(g.channels))).size;
    $("plan-stat").textContent=state.data.limits.groups>1?"Premium":"Gratuite";
    $("limits-stat").textContent=`${state.data.limits.groups} groupe(s) · ${state.data.limits.channels_per_group} salons / groupe`;
    $("group-count").textContent=`${state.groups.length}/${state.data.limits.groups}`;
    $("create-group").disabled=state.groups.length>=state.data.limits.groups;
    $("groups").replaceChildren();
    for(const group of state.groups.filter(g=>matches(g.name,$("group-search").value))) {
      const button=make("button",undefined,"group-item"); button.type="button"; button.setAttribute("aria-pressed",String(group.key===state.selected));
      const label=make("span",group.name,"group-label"); label.append(make("small",`${Object.keys(group.channels).length} salon(s)`));
      button.append(make("span","#","group-icon"),label); button.onclick=()=>{state.selected=group.key;$("channel-search").value="";render();}; $("groups").append(button);
    }
    if(!$("groups").children.length&&state.groups.length) $("groups").append(make("p","Aucun groupe trouvé.","muted"));
    const group=selected(); $("empty").hidden=!!group; $("group-editor").hidden=!group;
    if(group) {
      const entries=Object.entries(group.channels); $("group-title").textContent=group.name;
      $("group-description").textContent=`${entries.length} salon(s) relié(s) · ${new Set(Object.values(group.channels)).size} langue(s)`;
      $("add-channel").disabled=entries.length>=state.data.limits.channels_per_group;
      $("channels").replaceChildren();
      for(const [id,code] of entries) {
        const info=channel(id); if(!matches((info?.name||id)+" "+(info?.category||"")+" "+languageName(code),$("channel-search").value)) continue;
        const row=make("tr"), nameCell=make("td"), langCell=make("td"), actionCell=make("td");
        const name=make("strong"); name.append(make("span","#","hash"),document.createTextNode(info?.name||"Salon introuvable"));
        nameCell.append(name,make("small",info?info.category||"Sans catégorie":`ID ${id} · Supprimé ou inaccessible`,info?"":"warning"));
        const langButton=make("button",undefined,"language-button"); langButton.append(make("span",languageName(code)),make("span","⌄"));
        langButton.setAttribute("aria-label",`Modifier la langue de ${info?.name||id} : ${languageName(code)}`); langButton.onclick=()=>pickLanguage(group,id); langCell.append(langButton);
        const remove=make("button","✕","quiet"); remove.setAttribute("aria-label",`Retirer ${info?.name||id} du groupe`); remove.title="Retirer du groupe"; remove.onclick=()=>{delete group.channels[id];markDirty();}; actionCell.append(remove);
        row.append(nameCell,langCell,actionCell); $("channels").append(row);
      }
      $("no-channels").hidden=!!$("channels").children.length;
      $("no-channels").textContent=entries.length?"Aucun salon ne correspond à votre recherche.":"Aucun salon. Ajoutez des salons pour commencer à relier votre communauté.";
    }
    renderSave();
  }
  function openModal(title, help, submitLabel, build, submit, danger=false) {
    $("modal-title").textContent=title;$("modal-help").textContent=help;$("modal-body").replaceChildren();$("modal-error").textContent="";
    $("confirm-modal").textContent=submitLabel;$("confirm-modal").className=danger?"danger":"primary";
    build($("modal-body")); modalSubmit=submit; $("modal").showModal();
  }
  function nameModal(rename=false) {
    const group=rename?selected():null;
    if(!rename&&state.groups.length>=state.data.limits.groups) return notify("La limite de groupes de votre offre est atteinte.",true);
    let input;
    openModal(rename?"Renommer le groupe":"Créer un groupe","Un nom simple, par exemple « Discussions » ou « Annonces ».",rename?"Renommer":"Créer le groupe",body=>{
      const label=make("label","Nom du groupe","field-label"); label.htmlFor="group-name-input";input=make("input");input.id="group-name-input";input.maxLength=64;input.required=true;input.value=group?.name||"";input.autocomplete="off";body.append(label,input);
    },()=>{
      const name=input.value.trim();if(!name) throw new Error("Saisissez un nom de groupe.");
      if(state.groups.some(g=>g!==group&&normalize(g.name)===normalize(name))) throw new Error("Un groupe porte déjà ce nom.");
      if(group) group.name=name;else{const next={key:uid(),name,original_name:null,channels:{}};state.groups.push(next);state.selected=next.key;}
      $("group-search").value="";markDirty();return true;
    });
  }
  function pickLanguage(group,id) {
    let search, list;
    const draw=()=>{
      list.replaceChildren();
      for(const code of Object.keys(state.data.languages).sort((a,b)=>languageName(a).localeCompare(languageName(b),"fr"))) {
        const name=languageName(code);if(!matches(`${name} ${code} ${state.data.languages[code]}`,search.value)) continue;
        const row=make("div",undefined,"pick-row"),button=make("button");button.type="button";
        button.append(make("span",name+(group.channels[id]===code?" ✓":"")),make("small",code));
        button.onclick=()=>{group.channels[id]=code;markDirty();$("modal").close();};row.append(button);list.append(row);
      }
      if(!list.children.length)list.append(make("p","Aucune langue trouvée.","muted"));
    };
    openModal("Choisir une langue",`Langue du salon #${channel(id)?.name||id}. Cliquez sur une langue pour la sélectionner.`,"Fermer",body=>{
      search=make("input");search.type="search";search.placeholder="Rechercher : français, anglais, ja…";search.setAttribute("aria-label","Rechercher une langue");list=make("div",undefined,"picker-list");search.oninput=draw;body.append(search,list);draw();
    },()=>true);
  }
  function addChannels() {
    const group=selected(), remaining=state.data.limits.channels_per_group-Object.keys(group.channels).length;
    const choices=new Set(); let search,list,count,language;
    const draw=()=>{
      list.replaceChildren();
      for(const info of state.data.channels.filter(c=>!Object.hasOwn(group.channels,c.id)&&matches(`${c.name} ${c.category||""}`,search.value))) {
        const row=make("label",undefined,"pick-row"),check=make("input");check.type="checkbox";check.checked=choices.has(info.id);check.disabled=info.usable===false;
        const text=make("span","# "+info.name);text.append(make("small",(info.category||"Sans catégorie")+(info.usable===false?" · Permissions du bot insuffisantes":"")));
        check.onchange=()=>{if(check.checked&&choices.size>=remaining){check.checked=false;return notify(`Il reste ${remaining} place(s) dans ce groupe.`,true);}if(check.checked)choices.add(info.id);else choices.delete(info.id);count.textContent=`${choices.size} sélectionné(s) · ${remaining} place(s) disponible(s)`;};
        row.append(check,text);list.append(row);
      }
      if(!list.children.length)list.append(make("p","Aucun salon disponible pour cette recherche.","muted"));
    };
    openModal("Ajouter des salons","Recherchez vos salons et sélectionnez-en plusieurs. Vous pourrez ensuite ajuster leur langue individuellement.","Ajouter au groupe",body=>{
      const label=make("label","Langue à attribuer aux salons sélectionnés","field-label");label.htmlFor="add-language";
      language=make("select");language.id="add-language";
      for(const code of Object.keys(state.data.languages).sort((a,b)=>languageName(a).localeCompare(languageName(b),"fr"))) {const option=make("option",languageName(code));option.value=code;language.append(option);}language.value=Object.hasOwn(state.data.languages,"fr")?"fr":Object.keys(state.data.languages)[0];
      search=make("input");search.type="search";search.placeholder="Rechercher un salon ou une catégorie…";search.setAttribute("aria-label","Rechercher des salons disponibles");
      list=make("div",undefined,"picker-list");count=make("p",`0 sélectionné · ${remaining} place(s) disponible(s)`,"picker-count");search.oninput=draw;body.append(label,language,make("br"),make("br"),search,list,count);draw();
    },()=>{if(!choices.size)throw new Error("Sélectionnez au moins un salon.");for(const id of choices)group.channels[id]=language.value;markDirty();return true;});
  }
  function confirmAction(title,help,label,action,danger=false) {openModal(title,help,label,()=>{},()=>{action();return true;},danger);}
  function payload(){return {revision:state.data.revision,groups:state.groups.map(({name,original_name,channels})=>({name,original_name,channels}))};}
  async function save() {
    if(state.busy||!state.dirty)return;
    if(state.demo){const current=selected()?.name;const data={...clone(state.data),groups:payload().groups.map(g=>({...g,original_name:g.name})),revision:uid()};storage.setItem("tradlinker.demo",JSON.stringify(data));applyData(data);state.selected=state.groups.find(g=>g.name===current)?.key;render();return notify("Démonstration enregistrée dans cet onglet. Aucun serveur Discord modifié.");}
    setBusy(true);
    try {const data=await api(`/guilds/${state.data.guild.id}/config`,{method:"PUT",body:JSON.stringify(payload())});const current=selected()?.name;applyData(data);state.selected=state.groups.find(g=>g.name===current)?.key||state.groups[0]?.key;render();notify("Configuration enregistrée. Les réglages sont actifs sur votre serveur.");}
    catch(error){notify(error.message+(error.status===409?" Copiez vos changements si nécessaire, puis annulez les modifications pour recharger la configuration actuelle.":error.status===401?" Reconnectez-vous avec Discord pour continuer.":""),true);}
    finally{setBusy(false);}
  }
  function demoData() {
    return {guild:{id:"demo",name:"Communauté TradLinker"},limits:{groups:10,channels_per_group:15},revision:"demo",languages:window.TRADLINKER_LANGUAGES,channels:[
      {id:"101",name:"discussion-fr",category:"LA COMMUNAUTÉ"},{id:"102",name:"general-en",category:"LA COMMUNAUTÉ"},{id:"103",name:"charla-es",category:"LA COMMUNAUTÉ"},{id:"104",name:"diskussion-de",category:"LA COMMUNAUTÉ"},{id:"105",name:"annonces-fr",category:"INFORMATIONS"},{id:"106",name:"announcements-en",category:"INFORMATIONS"},{id:"107",name:"aide-fr",category:"ENTRAIDE"},{id:"108",name:"help-en",category:"ENTRAIDE"},{id:"109",name:"chat-it",category:"LA COMMUNAUTÉ"},{id:"110",name:"chat-ja",category:"LA COMMUNAUTÉ"}
    ],groups:[{name:"Discussions",original_name:"Discussions",channels:{"101":"fr","102":"en","103":"es","104":"de"}},{name:"Annonces",original_name:"Annonces",channels:{"105":"fr","106":"en"}},{name:"Entraide",original_name:"Entraide",channels:{"107":"fr","108":"en"}}]};
  }
  function showWorkspace(){ $("welcome").hidden=true;$("workspace").hidden=false;$("logout").hidden=false;$("demo-banner").hidden=!state.demo; }
  function startDemo(reset=false) {
    state.demo=true;let data;
    try {data=!reset&&JSON.parse(storage.getItem("tradlinker.demo"));}catch{}
    data=data||demoData();$("server").replaceChildren(new Option(data.guild.name,"demo"));showWorkspace();applyData(data);
  }
  async function loadGuild(id) {setBusy(true);try{applyData(await api(`/guilds/${id}/config`));}finally{setBusy(false);}}
  async function connect() {
    const data=await api("/me");state.demo=false;$("server").replaceChildren(...data.guilds.map(g=>new Option(g.name,g.id)));
    if(!data.guilds.length)throw new Error("Aucun serveur accessible : TradLinker doit être installé et vous devez avoir la permission Gérer les salons.");
    const requested=new URLSearchParams(location.search).get("guild")||storage.getItem("tradlinker.requested_guild");
    const target=data.guilds.find(g=>g.id===requested)?.id||data.guilds[0].id;
    $("server").value=target;await loadGuild(target);showWorkspace();storage.removeItem("tradlinker.requested_guild");
  }
  $("modal-form").onsubmit=event=>{event.preventDefault();try{if(modalSubmit())$("modal").close();}catch(error){$("modal-error").textContent=error.message;}};
  $("close-modal").onclick=$("cancel-modal").onclick=()=>$("modal").close();
  $("create-group").onclick=$("first-group").onclick=()=>nameModal();$("rename-group").onclick=()=>nameModal(true);
  $("delete-group").onclick=()=>{const group=selected();confirmAction("Supprimer ce groupe ?",`Le groupe « ${group.name} » et ses liaisons seront retirés à l’enregistrement. Les salons Discord eux-mêmes seront conservés.`,"Supprimer le groupe",()=>{state.groups=state.groups.filter(g=>g!==group);state.selected=state.groups[0]?.key||null;markDirty();},true);};
  $("add-channel").onclick=addChannels;$("group-search").oninput=$("channel-search").oninput=render;$("save").onclick=save;
  $("discard").onclick=()=>confirmAction("Annuler vos modifications ?","Les changements non enregistrés seront perdus et la configuration sera rechargée.","Recharger",()=>{if(state.demo)startDemo();else loadGuild(state.data.guild.id).catch(e=>notify(e.message,true));});
  $("server").onchange=async()=>{const next=$("server").value,previous=state.data.guild.id;$("server").value=previous;const change=()=>{loadGuild(next).then(()=>$("server").value=next).catch(e=>notify(e.message,true));};if(state.dirty)confirmAction("Changer de serveur ?","Les modifications non enregistrées de ce serveur seront perdues.","Changer de serveur",change);else change();};
  $("demo").onclick=()=>startDemo();$("reset-demo").onclick=()=>confirmAction("Réinitialiser la démonstration ?","Les essais de cet onglet seront remplacés par les exemples de départ.","Réinitialiser",()=>{storage.removeItem("tradlinker.demo");startDemo(true);});
  $("login").onclick=async()=>{if(!API.startsWith("https://"))return notify("L’adresse HTTPS du bot doit être configurée dans dashboard/config.js.",true);try{const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));const challenge=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));storage.setItem("tradlinker.login_verifier",verifier);const guild=new URLSearchParams(location.search).get("guild");if(guild)storage.setItem("tradlinker.requested_guild",guild);location.assign(API+"/dashboard/auth/login?challenge="+challenge);}catch{notify("La connexion nécessite un navigateur récent et une page HTTPS.",true);}};
  $("logout").onclick=()=>{const exit=async()=>{if(!state.demo&&state.token){try{await api("/logout",{method:"POST"});}catch{}}storage.removeItem("tradlinker.session");state.token=null;state.dirty=false;state.data=null;$("workspace").hidden=true;$("welcome").hidden=false;$("logout").hidden=true;};if(state.dirty)confirmAction("Quitter la configuration ?","Les modifications non enregistrées seront perdues.","Quitter",exit);else exit();};
  window.addEventListener("beforeunload",event=>{if(state.dirty){event.preventDefault();event.returnValue="";}});
  (async()=>{
    const hash=new URLSearchParams(location.hash.slice(1));
    if(hash.has("ticket")){history.replaceState(null,"",location.pathname+location.search);try{const result=await api("/exchange",{method:"POST",body:JSON.stringify({ticket:hash.get("ticket"),verifier:storage.getItem("tradlinker.login_verifier")})});storage.removeItem("tradlinker.login_verifier");state.token=result.token;storage.setItem("tradlinker.session",result.token);}catch(error){notify(error.message,true);return;}}
    if(hash.has("error")){history.replaceState(null,"",location.pathname+location.search);notify("La connexion Discord n’a pas abouti. Vous pouvez réessayer.",true);}
    if(new URLSearchParams(location.search).get("demo")==="1")return startDemo();
    if(state.token)try{await connect();}catch(error){notify(error.message,true);}
  })();
})();
