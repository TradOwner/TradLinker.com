"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const i18n = window.TradLinkerI18n;
  const t = i18n.t;
  // Private browsing or a local HTML preview may disable Web Storage.
  const memory = new Map();
  const storage = {getItem(key){try{return sessionStorage.getItem(key)??memory.get(key)??null;}catch{return memory.get(key)??null;}},setItem(key,value){memory.set(key,value);try{sessionStorage.setItem(key,value);}catch{}},removeItem(key){memory.delete(key);try{sessionStorage.removeItem(key);}catch{}}};
  const API = (window.TRADLINKER_API || "").replace(/\/$/, "");
  const state = {demo:false, token:storage.getItem("tradlinker.session"), data:null, groups:[], selected:null, dirty:false, busy:false,billing:null};
  let modalSubmit, noticeTimer, billingVersion=0;
  const make = (tag, text, cls) => {const el=document.createElement(tag); if(text!==undefined) el.textContent=text; if(cls) el.className=cls; return el;};
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => crypto.randomUUID();
  const selected = () => state.groups.find(g=>g.key===state.selected);
  const channel = id => state.data.channels.find(c=>c.id===id);
  const normalize = value => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const matches = (value, query) => normalize(value).includes(normalize(query));
  function languageName(code) {return i18n.languageName(code,state.data?.languages);}
  function notify(message, error=false) {
    $("notice").textContent=message; $("notice").className=error?"error":""; $("notice").hidden=false;
    clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$("notice").hidden=true, error?10000:5000);
  }
  async function api(path, options={}) {
    let response;try {response=await fetch(API+"/dashboard/api"+path, { ...options, headers:{"Content-Type":"application/json", ...(state.token?{"Authorization":"Bearer "+state.token}:{}), ...options.headers}, credentials:"omit", cache:"no-store"});} catch {throw new Error(t("Impossible de joindre le serveur. Vérifiez votre connexion et réessayez."));}
    let result={}; try {result=await response.json();} catch {}
    if(!response.ok) {
      if(response.status===401) {state.token=null; storage.removeItem("tradlinker.session");}
      const error=new Error(i18n.apiError(result.detail,response.status));
      error.status=response.status; error.billingCode=result.billing_code; throw error;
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
    $("save-status").textContent=state.busy?t("Connexion au serveur…"):state.dirty?t("Modifications non enregistrées"):t("Tout est à jour");
    $("save-detail").textContent=state.demo?t("Démonstration : vos essais restent dans cet onglet."):state.dirty?t("Enregistrez pour appliquer ces réglages à votre serveur."):t("Vos changements apparaîtront ici avant l’enregistrement.");
    document.querySelector(".savebar").classList.toggle("dirty",state.dirty);
    $("save").textContent=state.busy?t("Enregistrement…"):t("Enregistrer les modifications");
  }
  function applyData(data) {
    state.data=data; state.groups=data.groups.map(g=>({...clone(g),key:uid()})); state.selected=state.groups[0]?.key||null; state.dirty=false;
    $("group-search").value=""; $("channel-search").value=""; render();
    loadBilling(data.guild.id);
  }
  function render() {
    if(!state.data) return;
    const total=state.groups.reduce((n,g)=>n+Object.keys(g.channels).length,0);
    $("group-stat").textContent=state.groups.length; $("channel-stat").textContent=total;
    $("language-stat").textContent=new Set(state.groups.flatMap(g=>Object.values(g.channels))).size;
    $("plan-stat").textContent=state.data.limits.groups>1?t("Premium"):t("Gratuite");
    $("limits-stat").textContent=t("{groups} groupe(s) · {channels} salons / groupe",{groups:state.data.limits.groups,channels:state.data.limits.channels_per_group});
    $("group-count").textContent=`${state.groups.length}/${state.data.limits.groups}`;
    $("create-group").disabled=state.groups.length>=state.data.limits.groups;
    $("groups").replaceChildren();
    for(const group of state.groups.filter(g=>matches(g.name,$("group-search").value))) {
      const button=make("button",undefined,"group-item"); button.type="button"; button.setAttribute("aria-pressed",String(group.key===state.selected));
      const label=make("span",group.name,"group-label"); label.append(make("small",t("{count} salon(s)",{count:Object.keys(group.channels).length})));
      button.append(make("span","#","group-icon"),label); button.onclick=()=>{state.selected=group.key;$("channel-search").value="";render();}; $("groups").append(button);
    }
    if(!$("groups").children.length&&state.groups.length) $("groups").append(make("p",t("Aucun groupe trouvé."),"muted"));
    const group=selected(); $("empty").hidden=!!group; $("group-editor").hidden=!group;
    if(group) {
      const entries=Object.entries(group.channels); $("group-title").textContent=group.name;
      $("group-description").textContent=t("{channels} salon(s) relié(s) · {languages} langue(s)",{channels:entries.length,languages:new Set(Object.values(group.channels)).size});
      $("add-channel").disabled=entries.length>=state.data.limits.channels_per_group;
      $("channels").replaceChildren();
      for(const [id,code] of entries) {
        const info=channel(id); if(!matches((info?.name||id)+" "+(info?.category||"")+" "+languageName(code),$("channel-search").value)) continue;
        const row=make("tr"), nameCell=make("td"), langCell=make("td"), actionCell=make("td");
        const name=make("strong"); name.append(make("span","#","hash"),document.createTextNode(info?.name||t("Salon introuvable")));
        nameCell.append(name,make("small",info?info.category||t("Sans catégorie"):t("ID {id} · Supprimé ou inaccessible",{id}),info?"":"warning"));
        const langButton=make("button",undefined,"language-button"); langButton.append(make("span",languageName(code)),make("span","⌄"));
        langButton.setAttribute("aria-label",t("Modifier la langue de {channel} : {language}",{channel:info?.name||id,language:languageName(code)})); langButton.onclick=()=>pickLanguage(group,id); langCell.append(langButton);
        const remove=make("button","✕","quiet"); remove.setAttribute("aria-label",t("Retirer {channel} du groupe",{channel:info?.name||id})); remove.title=t("Retirer du groupe"); remove.onclick=()=>{delete group.channels[id];markDirty();}; actionCell.append(remove);
        row.append(nameCell,langCell,actionCell); $("channels").append(row);
      }
      $("no-channels").hidden=!!$("channels").children.length;
      $("no-channels").textContent=entries.length?t("Aucun salon ne correspond à votre recherche."):t("Aucun salon. Ajoutez des salons pour commencer à relier votre communauté.");
    }
    renderSave();
    renderBilling();
  }
  function billingContext(guildId,version) {return state.data?.guild.id===guildId && billingVersion===version && !state.demo;}
  function billingButton(label,action,style="primary") {
    const button=make("button",t(label),style);button.type="button";button.disabled=!!state.billing?.pending;button.onclick=action;return button;
  }
  function renderBilling() {
    const billing=state.billing;
    $("premium-refresh").disabled=state.demo || !!billing?.pending || !!billing?.loading;
    $("premium-title").textContent=t("Premium pour ce serveur");$("premium-actions").replaceChildren();$("premium-note").textContent="";$("premium-status").hidden=false;
    if(state.demo) {
      $("premium-status").textContent=t("Mode démonstration");$("premium-summary").textContent=t("L’achat et la gestion du Premium sont désactivés dans la démonstration.");
      const demoButton=billingButton("Gérer mon abonnement",()=>{});demoButton.disabled=true;$("premium-actions").append(demoButton);return;
    }
    if(!billing || billing.loading) {$("premium-status").hidden=true;$("premium-summary").textContent=t("Chargement de l’offre…");return;}
    if(billing.error) {$("premium-status").hidden=true;$("premium-summary").textContent=t("Impossible de charger les informations Premium. Réessayez.");$("premium-actions").append(billingButton("Réessayer",()=>loadBilling(state.data.guild.id),"secondary"));return;}
    $("premium-status").textContent=t(billing.premium?"Premium actif":"Offre gratuite");
    $("premium-summary").textContent=t(billing.subscriptions.length?"Seuls vos abonnements pour ce serveur sont affichés.":billing.has_other_subscriber?"Cet abonnement est payé par une autre personne. Seul le souscripteur peut le gérer.":"L’offre Premium porte sur le serveur sélectionné.");
    if(!billing.subscriptions.length) {
      $("premium-actions").append(billingButton(billing.premium?"Souscrire pour ce serveur":"Passer ce serveur en Premium",()=>beginBilling("checkout")));
    } else {
      for(const [index,subscription] of billing.subscriptions.entries()) {
        const row=make("div",undefined,"premium-subscription");
        if(billing.subscriptions.length>1)row.append(make("strong",t("Abonnement {number}",{number:index+1})));
        const manage=billingButton("Gérer mon abonnement",()=>beginBilling("manage",subscription.subscription_id),"secondary");manage.dataset.subscriptionId=subscription.subscription_id;row.append(manage);
        if(billing.shared.has(subscription.subscription_id)) {
          row.append(make("p",t("Ce client Stripe contient plusieurs abonnements. La résiliation ciblée permet de conserver les autres abonnements."),"premium-notice"));
          const cancel=billingButton("Résilier cet abonnement",()=>beginBilling("cancel",subscription.subscription_id),"danger");cancel.dataset.subscriptionId=subscription.subscription_id;row.append(cancel);
        }
        $("premium-actions").append(row);
      }
      $("premium-note").textContent=t("Aucune résiliation n’est effectuée ici : Stripe vous demandera confirmation.");
    }
    if(billing.pending)$("premium-note").textContent=t("Ouverture de Stripe…");
  }
  async function loadBilling(guildId) {
    const version=++billingVersion;
    state.billing={loading:!state.demo,error:false,pending:false,premium:state.data?.limits.groups>1,subscriptions:[],has_other_subscriber:false,shared:new Set()};renderBilling();
    if(state.demo)return;
    try {
      const result=await api(`/guilds/${guildId}/billing`);
      if(!billingContext(guildId,version))return;
      if(typeof result.premium!=="boolean" || !Array.isArray(result.subscriptions))throw new Error("Invalid billing response");
      const subscriptions=result.subscriptions.filter(item=>item&&typeof item.subscription_id==="string");
      state.billing={loading:false,error:false,pending:false,premium:result.premium,subscriptions,has_other_subscriber:!!result.has_other_subscriber,shared:new Set()};
    } catch {if(billingContext(guildId,version))state.billing.error=true;}
    finally {if(billingContext(guildId,version)){state.billing.loading=false;renderBilling();}}
  }
  function beginBilling(action,subscriptionId) {
    if(state.demo || state.billing?.pending || !state.data)return;
    const guildId=state.data.guild.id,version=billingVersion;
    const proceed=()=>{
      if(!billingContext(guildId,version))return;
      const confirmedDraft=state.dirty?JSON.stringify(payload()):null;
      runBilling(action,subscriptionId,guildId,version,confirmedDraft);
    };
    if(state.dirty)confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),proceed);
    else proceed();
  }
  async function runBilling(action,subscriptionId,guildId,version,confirmedDraft) {
    if(!billingContext(guildId,version))return;
    state.billing.pending=true;renderBilling();
    try {
      const result=await api(`/guilds/${guildId}/billing/${action==="checkout"?"checkout":"portal"}`,{method:"POST",body:JSON.stringify({locale:i18n.language,...action!=="checkout"?{subscription_id:subscriptionId,action}:{}})});
      if(!billingContext(guildId,version))return;
      let destination;try{destination=new URL(result.url);if(destination.protocol!=="https:")throw new Error();}catch{throw new Error(t("Le lien Stripe reçu n’est pas valide. Réessayez."));}
      const leave=()=>{if(!billingContext(guildId,version))return;state.dirty=false;location.assign(destination.href);};
      if(state.dirty && JSON.stringify(payload())!==confirmedDraft)confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),leave);
      else leave();
    } catch(error) {
      if(!billingContext(guildId,version))return;
      if(error.billingCode==="shared_customer" && subscriptionId)state.billing.shared.add(subscriptionId);
      notify(error.message,true);
    } finally {if(billingContext(guildId,version)){state.billing.pending=false;renderBilling();}}
  }
  function openModal(title, help, submitLabel, build, submit, danger=false) {
    $("modal-title").textContent=title;$("modal-help").textContent=help;$("modal-body").replaceChildren();$("modal-error").textContent="";
    $("confirm-modal").textContent=submitLabel;$("confirm-modal").className=danger?"danger":"primary";
    build($("modal-body")); modalSubmit=submit; $("modal").showModal();
  }
  function nameModal(rename=false) {
    const group=rename?selected():null;
    if(!rename&&state.groups.length>=state.data.limits.groups) return notify(t("La limite de groupes de votre offre est atteinte."),true);
    let input;
    openModal(rename?t("Renommer le groupe"):t("Créer un groupe"),t("Un nom simple, par exemple « Discussions » ou « Annonces »."),rename?t("Renommer"):t("Créer le groupe"),body=>{
      const label=make("label",t("Nom du groupe"),"field-label"); label.htmlFor="group-name-input";input=make("input");input.id="group-name-input";input.maxLength=64;input.required=true;input.value=group?.name||"";input.autocomplete="off";body.append(label,input);
    },()=>{
      const name=input.value.trim();if(!name) throw new Error(t("Saisissez un nom de groupe."));
      if(state.groups.some(g=>g!==group&&normalize(g.name)===normalize(name))) throw new Error(t("Un groupe porte déjà ce nom."));
      if(group) group.name=name;else{const next={key:uid(),name,original_name:null,channels:{}};state.groups.push(next);state.selected=next.key;}
      $("group-search").value="";markDirty();return true;
    });
  }
  function pickLanguage(group,id) {
    let search, list;
    const draw=()=>{
      list.replaceChildren();
      for(const code of Object.keys(state.data.languages).sort((a,b)=>languageName(a).localeCompare(languageName(b),i18n.language))) {
        const name=languageName(code);if(!matches(`${name} ${code} ${state.data.languages[code]}`,search.value)) continue;
        const row=make("div",undefined,"pick-row"),button=make("button");button.type="button";
        button.append(make("span",name+(group.channels[id]===code?" ✓":"")),make("small",code));
        button.onclick=()=>{group.channels[id]=code;markDirty();$("modal").close();};row.append(button);list.append(row);
      }
      if(!list.children.length)list.append(make("p",t("Aucune langue trouvée."),"muted"));
    };
    openModal(t("Choisir une langue"),t("Langue du salon #{channel}. Cliquez sur une langue pour la sélectionner.",{channel:channel(id)?.name||id}),t("Fermer"),body=>{
      search=make("input");search.type="search";search.placeholder=t("Rechercher : français, anglais, ja…");search.setAttribute("aria-label",t("Rechercher une langue"));list=make("div",undefined,"picker-list");search.oninput=draw;body.append(search,list);draw();
    },()=>true);
  }
  function addChannels() {
    const group=selected(), remaining=state.data.limits.channels_per_group-Object.keys(group.channels).length;
    const choices=new Set(); let search,list,count,language;
    const draw=()=>{
      list.replaceChildren();
      for(const info of state.data.channels.filter(c=>!Object.hasOwn(group.channels,c.id)&&matches(`${c.name} ${c.category||""}`,search.value))) {
        const row=make("label",undefined,"pick-row"),check=make("input");check.type="checkbox";check.checked=choices.has(info.id);check.disabled=info.usable===false;
        const text=make("span","# "+info.name);text.append(make("small",(info.category||t("Sans catégorie"))+(info.usable===false?t(" · Permissions du bot insuffisantes"):"")));
        check.onchange=()=>{if(check.checked&&choices.size>=remaining){check.checked=false;return notify(t("Il reste {count} place(s) dans ce groupe.",{count:remaining}),true);}if(check.checked)choices.add(info.id);else choices.delete(info.id);count.textContent=t("{selected} sélectionné(s) · {remaining} place(s) disponible(s)",{selected:choices.size,remaining});};
        row.append(check,text);list.append(row);
      }
      if(!list.children.length)list.append(make("p",t("Aucun salon disponible pour cette recherche."),"muted"));
    };
    openModal(t("Ajouter des salons"),t("Recherchez vos salons et sélectionnez-en plusieurs. Vous pourrez ensuite ajuster leur langue individuellement."),t("Ajouter au groupe"),body=>{
      const label=make("label",t("Langue à attribuer aux salons sélectionnés"),"field-label");label.htmlFor="add-language";
      language=make("select");language.id="add-language";
      for(const code of Object.keys(state.data.languages).sort((a,b)=>languageName(a).localeCompare(languageName(b),i18n.language))) {const option=make("option",languageName(code));option.value=code;language.append(option);}language.value=Object.hasOwn(state.data.languages,i18n.language)?i18n.language:(Object.hasOwn(state.data.languages,"en")?"en":Object.keys(state.data.languages)[0]);
      search=make("input");search.type="search";search.placeholder=t("Rechercher un salon ou une catégorie…");search.setAttribute("aria-label",t("Rechercher des salons disponibles"));
      list=make("div",undefined,"picker-list");count=make("p",t("{selected} sélectionné(s) · {remaining} place(s) disponible(s)",{selected:0,remaining}),"picker-count");search.oninput=draw;body.append(label,language,make("br"),make("br"),search,list,count);draw();
    },()=>{if(!choices.size)throw new Error(t("Sélectionnez au moins un salon."));for(const id of choices)group.channels[id]=language.value;markDirty();return true;});
  }
  function confirmAction(title,help,label,action,danger=false) {openModal(title,help,label,()=>{},()=>{action();return true;},danger);}
  function payload(){return {revision:state.data.revision,groups:state.groups.map(({name,original_name,channels})=>({name,original_name,channels}))};}
  async function save() {
    if(state.busy||!state.dirty)return;
    if(state.demo){const current=selected()?.name;const data={...clone(state.data),groups:payload().groups.map(g=>({...g,original_name:g.name})),revision:uid()};storage.setItem("tradlinker.demo",JSON.stringify(data));applyData(data);state.selected=state.groups.find(g=>g.name===current)?.key;render();return notify(t("Démonstration enregistrée dans cet onglet. Aucun serveur Discord modifié."));}
    setBusy(true);
    try {const data=await api(`/guilds/${state.data.guild.id}/config`,{method:"PUT",body:JSON.stringify(payload())});const current=selected()?.name;applyData(data);state.selected=state.groups.find(g=>g.name===current)?.key||state.groups[0]?.key;render();notify(t("Configuration enregistrée. Les réglages sont actifs sur votre serveur."));}
    catch(error){notify(error.message+(error.status===409?" "+t("Copiez vos changements si nécessaire, puis annulez les modifications pour recharger la configuration actuelle."):error.status===401?" "+t("Reconnectez-vous avec Discord pour continuer."):""),true);}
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
    if(!data.guilds.length)throw new Error(t("Aucun serveur accessible : TradLinker doit être installé et vous devez avoir la permission Gérer les salons."));
    const requested=new URLSearchParams(location.search).get("guild")||storage.getItem("tradlinker.requested_guild");
    const target=data.guilds.find(g=>g.id===requested)?.id||data.guilds[0].id;
    $("server").value=target;await loadGuild(target);showWorkspace();storage.removeItem("tradlinker.requested_guild");
  }
  $("premium-refresh").onclick=()=>{
    if(state.demo || !state.data)return;
    const refresh=()=>loadGuild(state.data.guild.id).catch(error=>notify(error.message,true));
    if(state.dirty)confirmAction(t("Annuler vos modifications ?"),t("Les changements non enregistrés seront perdus et la configuration sera rechargée."),t("Recharger"),refresh);
    else refresh();
  };
  $("modal-form").onsubmit=event=>{event.preventDefault();try{if(modalSubmit())$("modal").close();}catch(error){$("modal-error").textContent=error.message;}};
  $("close-modal").onclick=$("cancel-modal").onclick=()=>$("modal").close();
  $("create-group").onclick=$("first-group").onclick=()=>nameModal();$("rename-group").onclick=()=>nameModal(true);
  $("delete-group").onclick=()=>{const group=selected();confirmAction(t("Supprimer ce groupe ?"),t("Le groupe « {name} » et ses liaisons seront retirés à l’enregistrement. Les salons Discord eux-mêmes seront conservés.",{name:group.name}),t("Supprimer le groupe"),()=>{state.groups=state.groups.filter(g=>g!==group);state.selected=state.groups[0]?.key||null;markDirty();},true);};
  $("add-channel").onclick=addChannels;$("group-search").oninput=$("channel-search").oninput=render;$("save").onclick=save;
  $("discard").onclick=()=>confirmAction(t("Annuler vos modifications ?"),t("Les changements non enregistrés seront perdus et la configuration sera rechargée."),t("Recharger"),()=>{if(state.demo)startDemo();else loadGuild(state.data.guild.id).catch(e=>notify(e.message,true));});
  $("server").onchange=async()=>{const next=$("server").value,previous=state.data.guild.id;$("server").value=previous;const change=()=>{loadGuild(next).then(()=>$("server").value=next).catch(e=>notify(e.message,true));};if(state.dirty)confirmAction(t("Changer de serveur ?"),t("Les modifications non enregistrées de ce serveur seront perdues."),t("Changer de serveur"),change);else change();};
  $("demo").onclick=()=>startDemo();$("reset-demo").onclick=()=>confirmAction(t("Réinitialiser la démonstration ?"),t("Les essais de cet onglet seront remplacés par les exemples de départ."),t("Réinitialiser"),()=>{storage.removeItem("tradlinker.demo");startDemo(true);});
  $("login").onclick=async()=>{if(!API.startsWith("https://"))return notify(t("L’adresse HTTPS du bot doit être configurée dans dashboard/config.js."),true);try{const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));const challenge=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));storage.setItem("tradlinker.login_verifier",verifier);storage.setItem("tradlinker.login_language",i18n.language);const guild=new URLSearchParams(location.search).get("guild");if(guild)storage.setItem("tradlinker.requested_guild",guild);location.assign(API+"/dashboard/auth/login?challenge="+challenge);}catch{notify(t("La connexion nécessite un navigateur récent et une page HTTPS."),true);}};
  $("logout").onclick=()=>{const exit=async()=>{if(!state.demo&&state.token){try{await api("/logout",{method:"POST"});}catch{}}storage.removeItem("tradlinker.session");state.token=null;state.dirty=false;state.data=null;state.billing=null;++billingVersion;$("workspace").hidden=true;$("welcome").hidden=false;$("logout").hidden=true;};if(state.dirty)confirmAction(t("Quitter la configuration ?"),t("Les modifications non enregistrées seront perdues."),t("Quitter"),exit);else exit();};
  window.addEventListener("tradlinker:languagechange",()=>{if($("modal").open)$("modal").close();$("notice").hidden=true;if(state.data)render();});
  window.addEventListener("beforeunload",event=>{if(state.dirty){event.preventDefault();event.returnValue="";}});
  (async()=>{
    const hash=new URLSearchParams(location.hash.slice(1));
    if(hash.has("ticket")){history.replaceState(null,"",location.pathname+location.search);try{const result=await api("/exchange",{method:"POST",body:JSON.stringify({ticket:hash.get("ticket"),verifier:storage.getItem("tradlinker.login_verifier")})});storage.removeItem("tradlinker.login_verifier");state.token=result.token;storage.setItem("tradlinker.session",result.token);}catch(error){notify(error.message,true);return;}}
    if(hash.has("error")){history.replaceState(null,"",location.pathname+location.search);notify(t("La connexion Discord n’a pas abouti. Vous pouvez réessayer."),true);}
    if(new URLSearchParams(location.search).get("demo")==="1")return startDemo();
    if(state.token)try{await connect();}catch(error){notify(error.message,true);}
  })();
})();
