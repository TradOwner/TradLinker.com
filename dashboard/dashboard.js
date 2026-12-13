"use strict";
(() => {
  const $ = id => document.getElementById(id);
  const i18n = window.TradLinkerI18n;
  const t = i18n.t;
  // Private browsing or a local HTML preview may disable Web Storage.
  const memory = new Map();
  const storage = {getItem(key){try{return sessionStorage.getItem(key)??memory.get(key)??null;}catch{return memory.get(key)??null;}},setItem(key,value){memory.set(key,value);try{sessionStorage.setItem(key,value);}catch{}},removeItem(key){memory.delete(key);try{sessionStorage.removeItem(key);}catch{}}};
  const API = (window.TRADLINKER_API || "").replace(/\/$/, "");
  const state = {demo:false, token:storage.getItem("tradlinker.session"), userId:null, data:null, groups:[], selected:null, dirty:false, busy:false,billing:null,suite:null,tradlinkerReady:true,tradlinkerLoaded:false};
  let modalSubmit, noticeTimer, billingVersion=0,guildVersion=0,sessionVersion=0,linkerPending=null,linkerSnapshot=null,linkerRecover=true;
  const make = (tag, text, cls) => {const el=document.createElement(tag); if(text!==undefined) el.textContent=text; if(cls) el.className=cls; return el;};
  const clone = value => JSON.parse(JSON.stringify(value));
  const uid = () => crypto.randomUUID();
  let draftSession=storage.getItem("tradlinker.draft_session")||uid(), confirmedNavigation=false;
  storage.setItem("tradlinker.draft_session",draftSession);
  const selected = () => state.groups.find(g=>g.key===state.selected);
  const channel = id => state.data.channels.find(c=>c.id===id);
  const assignedGroup = (id,except) => state.groups.find(group=>group!==except&&Object.hasOwn(group.channels,id));
  const normalize = value => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase();
  const matches = (value, query) => normalize(value).includes(normalize(query));
  function languageName(code) {return i18n.languageName(code,state.data?.languages);}
  function notify(message, error=false) {
    $("notice").textContent=message; $("notice").className=error?"error":""; $("notice").hidden=false;
    clearTimeout(noticeTimer); noticeTimer=setTimeout(()=>$("notice").hidden=true, error?10000:5000);
  }
  async function api(path, options={}) {
    const requestToken=state.token,requestVersion=sessionVersion;
    let response;try {response=await fetch(API+"/dashboard/api"+path, { ...options, headers:{"Content-Type":"application/json", ...(requestToken?{"Authorization":"Bearer "+requestToken}:{}), ...options.headers}, credentials:"omit", cache:"no-store"});} catch {throw new Error(t("Impossible de joindre le serveur. Vérifiez votre connexion et réessayez."));}
    let result={}; try {result=await response.json();} catch {}
    if(!response.ok) {
      if(response.status===401&&requestToken&&state.token===requestToken&&sessionVersion===requestVersion&&!state.demo)expireSession();
      const suiteMessages={config_conflict:"La configuration a été modifiée ailleurs. Rechargez-la avant d’enregistrer.",manage_guild_required:"La permission Gérer le serveur est requise.",invalid_config:"Les réglages ne sont pas valides.",channel_unavailable:"Un salon est introuvable ou ses permissions sont insuffisantes.",backup_failed:"La sauvegarde n’a pas pu être confirmée. Rechargez la configuration avant de réessayer.",records_unavailable:"Ce service est temporairement indisponible. Réessayez.",bot_unavailable:"Ce service est temporairement indisponible. Réessayez.",suite_unavailable:"Ce service est temporairement indisponible. Réessayez.",invalid_request:"La demande n’est pas valide.",forbidden:"Vous n’avez pas les permissions nécessaires pour ce réglage.",unsupported_action:"Cette action n’est pas disponible."};
      for(const [code,alias] of Object.entries({revision_conflict:"config_conflict",persistence_failed:"backup_failed",discord_action_failed:"backup_failed",unavailable:"suite_unavailable",channel_forbidden:"channel_unavailable",role_forbidden:"forbidden",invalid_groups:"invalid_config",coordination_limit:"invalid_config",invalid_request_id:"invalid_request",unknown_action:"unsupported_action",not_found:"config_conflict",message_forbidden:"forbidden"}))suiteMessages[code]=suiteMessages[alias];
      suiteMessages.premium_required="Un accès Premium est nécessaire pour configurer TradCoord.";suiteMessages.job_busy="Traitement en cours…";
      const billingMessages={shared_customer:"Ce client Stripe contient plusieurs abonnements. Utilisez la résiliation ciblée pour préserver les autres abonnements.",not_owned:"Abonnement introuvable pour ce compte Discord.",inconsistent:"Les informations de cet abonnement ne correspondent pas au souscripteur. Contactez le support.",already_subscribed:"Vous avez déjà un abonnement actif. Utilisez sa gestion.",ended:"Cet abonnement est déjà terminé. Rechargez la page pour actualiser son statut.",checkout_completed:"Le paiement est déjà terminé. Attendez la confirmation Stripe avant de réessayer.",stripe_error:"Une erreur Stripe empêche de créer ce lien. Réessayez ou contactez le support.",records_unavailable:"Les informations de facturation ne sont pas disponibles. Contactez le support.",unavailable:"La facturation Premium est temporairement indisponible. Réessayez plus tard."};
      const error=new Error(suiteMessages[result.suite_code]?t(suiteMessages[result.suite_code]):billingMessages[result.billing_code]?t(billingMessages[result.billing_code]):i18n.apiError(result.detail,response.status));
      error.status=response.status; error.billingCode=result.billing_code;error.suiteCode=result.suite_code;error.applied=result.applied??result.state_applied;error.reloadRequired=!!result.reload_required; throw error;
    }
    return result;
  }
  function setBusy(busy) {
    state.busy=busy;
    $("workspace").inert=busy;
    renderSave();
  }
  function draftKey(id=state.data?.guild.id) {return id?"tradlinker.draft."+(state.demo?"demo":draftSession+"."+(state.userId||"session"))+"."+id:null;}
  function rememberDraft() {
    const key=draftKey();if(!key||!state.dirty)return;
    storage.setItem(key,JSON.stringify({...payload(),selectedName:selected()?.name}));
  }
  function invalidateRequests({preserveSnapshots=false}={}) {
    ++sessionVersion;++guildVersion;++billingVersion;linkerPending=null;linkerSnapshot=null;
    window.TradLinkerSuite?.invalidateRequests({preserveSnapshots});
  }
  function expireSession() {
    rememberDraft();
    if(state.userId)storage.setItem("tradlinker.reauth",JSON.stringify({userId:state.userId,session:draftSession}));
    state.token=null;storage.removeItem("tradlinker.session");++billingVersion;
    window.TradLinkerSuite?.invalidateRequests();
    if($("modal").open)$("modal").close();
    $("workspace").hidden=true;$("welcome").hidden=false;
    notify(t("Reconnectez-vous avec Discord pour continuer."),true);
  }
  function deferredLinkerDraft(id=state.data?.guild.id) {
    if(!id||id===state.data?.guild.id&&state.tradlinkerLoaded&&state.tradlinkerReady)return null;
    let draft;try{draft=JSON.parse(storage.getItem(draftKey(id)));}catch{}
    return draft&&typeof draft.revision==="string"&&Array.isArray(draft.groups)?draft:null;
  }
  function otherLinkerDrafts() {return (state.suite?.guilds||[]).filter(guild=>guild.id!==state.data?.guild.id).flatMap(guild=>{const draft=deferredLinkerDraft(guild.id);return draft?[{guild: guild.id,draft}]:[];});}
  function hasLinkerChanges() {return state.dirty||!!deferredLinkerDraft();}
  function restoreDraft() {
    const key=draftKey();if(!key)return false;
    let draft;try{draft=JSON.parse(storage.getItem(key));}catch{}
    if(!draft||typeof draft.revision!=="string"||!Array.isArray(draft.groups)||draft.groups.some(group=>!group||typeof group.name!=="string"||!group.channels||typeof group.channels!=="object"||Array.isArray(group.channels)))return false;
    // Keep the original revision: a recovered draft must never overwrite a
    // configuration changed by Discord commands or by another administrator.
    const conflict=draft.revision!==state.data.revision;
    state.data={...state.data,revision:draft.revision};state.groups=draft.groups.map(group=>({...clone(group),key:uid()}));
    state.selected=state.groups.find(group=>group.name===draft.selectedName)?.key||state.groups[0]?.key||null;state.dirty=true;
    notify(t(conflict?"La configuration a été modifiée ailleurs. Rechargez-la avant d’enregistrer.":"Brouillon récupéré dans cet onglet. Vos modifications ne sont pas encore enregistrées."),conflict);
    return true;
  }
  function leavePage(url) {
    rememberDraft();confirmedNavigation=true;
    try {location.assign(url);} finally {setTimeout(()=>confirmedNavigation=false,500);}
  }
  function markDirty() {state.dirty=true;rememberDraft();render();}
  function renderSave() {
    $("save").disabled=!state.dirty||state.busy; $("discard").disabled=!state.dirty||state.busy;
    $("save-status").textContent=state.busy?t("Connexion au serveur…"):state.dirty?t("Modifications non enregistrées"):t("Tout est à jour");
    $("save-detail").textContent=state.demo?t("Démonstration : vos essais restent dans cet onglet."):state.dirty?t("Enregistrez pour appliquer ces réglages à votre serveur."):t("Vos changements apparaîtront ici avant l’enregistrement.");
    document.querySelector(".savebar").classList.toggle("dirty",state.dirty);
    $("save").textContent=state.busy?t("Enregistrement…"):t("Enregistrer les modifications");
  }
  function applyData(data,{recover=false,preserveDraft=false,billing=true}={}) {
    if(!data.polls&&state.data?.guild.id===data.guild.id&&state.data.polls)data={...data,polls:state.data.polls};
    state.data=data; state.groups=data.groups.map(g=>({...clone(g),key:uid()})); state.selected=state.groups[0]?.key||null; state.dirty=false;
    if(recover)restoreDraft();else if(!preserveDraft)storage.removeItem(draftKey());
    $("group-search").value=""; $("channel-search").value=""; render();
    if(billing)loadBilling(data.guild.id);
    window.dispatchEvent(new CustomEvent("tradlinker:guild-loaded",{detail:{guild:data.guild}}));
  }
  function render() {
    if(!state.data) return;
    const total=state.groups.reduce((n,g)=>n+Object.keys(g.channels).length,0);
    $("group-stat").textContent=state.groups.length; $("channel-stat").textContent=total;
    $("language-stat").textContent=new Set(state.groups.flatMap(g=>Object.values(g.channels))).size;
    $("plan-stat").textContent=state.data.limits.groups>1?t("Premium"):t("Gratuite");
    $("limits-stat").textContent=t("{groups} groupe(s) · {channels} salons / groupe",{groups:state.data.limits.groups,channels:state.data.limits.channels_per_group});
    if(state.data.polls)$("limits-stat").textContent+=" · "+t("{active}/{limit} sondages actifs",state.data.polls);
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
  function hasUnsavedChanges(){return hasLinkerChanges()||otherLinkerDrafts().length>0||!!window.TradLinkerSuite?.hasUnsavedChanges();}
  function billingDraftFingerprint(){return JSON.stringify({linker:state.dirty?payload():deferredLinkerDraft(),otherLinker:otherLinkerDrafts(),suite:window.TradLinkerSuite?.draftFingerprint()||null});}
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
      const result=await api(`${state.suite?"/suite":""}/guilds/${guildId}/billing`);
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
      const confirmedDraft=billingDraftFingerprint();
      runBilling(action,subscriptionId,guildId,version,confirmedDraft);
    };
    if(hasUnsavedChanges())confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),proceed);
    else proceed();
  }
  async function runBilling(action,subscriptionId,guildId,version,confirmedDraft) {
    if(!billingContext(guildId,version))return;
    state.billing.pending=true;renderBilling();
    try {
      const result=await api(`${state.suite?"/suite":""}/guilds/${guildId}/billing/${action==="checkout"?"checkout":"portal"}`,{method:"POST",body:JSON.stringify({locale:i18n.language,...action!=="checkout"?{subscription_id:subscriptionId,action}:{}})});
      if(!billingContext(guildId,version))return;
      let destination;try{destination=new URL(result.url);if(destination.protocol!=="https:")throw new Error();}catch{throw new Error(t("Le lien Stripe reçu n’est pas valide. Réessayez."));}
      const leave=()=>{if(!billingContext(guildId,version))return;leavePage(destination.href);};
      if(hasUnsavedChanges() && billingDraftFingerprint()!==confirmedDraft)confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),leave);
      else leave();
    } catch(error) {
      if(!billingContext(guildId,version))return;
      if(error.billingCode==="shared_customer" && subscriptionId)state.billing.shared.add(subscriptionId);
      notify(error.message,true);
    } finally {if(billingContext(guildId,version)){state.billing.pending=false;renderBilling();}}
  }
  function openModal(title, help, submitLabel, build, submit, danger=false) {
    $("modal-title").textContent=title;$("modal-help").textContent=help;$("modal-body").replaceChildren();$("modal-error").textContent="";
    $("modal-body").oninput=null;$("modal-body").onchange=null;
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
        const owner=assignedGroup(info.id,group);
        const row=make("label",undefined,"pick-row"),check=make("input");check.type="checkbox";check.checked=choices.has(info.id);check.disabled=info.usable===false||!!owner;
        const text=make("span","# "+info.name);text.append(make("small",(info.category||t("Sans catégorie"))+(owner?t(" · Déjà dans le groupe « {group} »",{group:owner.name}):info.usable===false?t(" · Permissions du bot insuffisantes"):"")));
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
    },()=>{if(!choices.size)throw new Error(t("Sélectionnez au moins un salon."));if([...choices].some(id=>assignedGroup(id,group)))throw new Error(t("Un salon ne peut appartenir qu’à un seul groupe. Retirez-le de son groupe actuel avant de l’ajouter ailleurs."));for(const id of choices)group.channels[id]=language.value;markDirty();return true;});
  }
  function confirmAction(title,help,label,action,danger=false) {openModal(title,help,label,()=>{},()=>{action();return true;},danger);}
  function payload(){return {revision:state.data.revision,groups:state.groups.map(({name,original_name,channels})=>({name,original_name,channels}))};}
  async function save() {
    if(state.busy||!state.dirty)return;
    const assigned=new Set();for(const group of state.groups)for(const id of Object.keys(group.channels)){if(assigned.has(id))return notify(t("Un salon ne peut appartenir qu’à un seul groupe. Retirez-le de son groupe actuel avant de l’ajouter ailleurs."),true);assigned.add(id);}
    if(state.demo){const current=selected()?.name;const data={...clone(state.data),groups:payload().groups.map(g=>({...g,original_name:g.name})),revision:uid()};storage.setItem(demoStorageKey(data.guild.id),JSON.stringify(data));applyData(data);state.selected=state.groups.find(g=>g.name===current)?.key;render();return notify(t("Démonstration enregistrée dans cet onglet. Aucun serveur Discord modifié."));}
    const id=state.data.guild.id,version=guildVersion,sessionVersionAtSave=sessionVersion,token=state.token,user=state.userId,session=draftSession;
    const current=(expired=false)=>sessionVersion===sessionVersionAtSave&&linkerContext(id,version,token,user,session,expired);
    setBusy(true);
    try {const data=await api(`/guilds/${id}/config`,{method:"PUT",body:JSON.stringify(payload())});if(!current())return;const name=selected()?.name;applyData(data);state.selected=state.groups.find(g=>g.name===name)?.key||state.groups[0]?.key;render();notify(t("Configuration enregistrée. Les réglages sont actifs sur votre serveur."));}
    catch(error){if(current(error.status===401))notify(error.message+(error.status===409?" "+t("Copiez vos changements si nécessaire, puis annulez les modifications pour recharger la configuration actuelle."):""),true);}
    finally{if(current(true))setBusy(false);}
  }
  function demoGuilds(){return [
    {id:"demo",name:t("Démo : les trois bots"),bots:{tradlinker:true,tradassist:true,tradcoord:true}},
    {id:"demo-free",name:t("Démo : serveur gratuit"),bots:{tradlinker:true,tradassist:true,tradcoord:true}},
    {id:"demo-install",name:t("Démo : bots à installer"),bots:{tradlinker:false,tradassist:false,tradcoord:false}}
  ];}
  function demoStorageKey(id){return id==="demo"?"tradlinker.demo":"tradlinker.demo."+id;}
  function demoData(id="demo") {
    const guild=demoGuilds().find(item=>item.id===id)||demoGuilds()[0];
    const data={guild,limits:{groups:id==="demo"?10:1,channels_per_group:id==="demo"?15:5},revision:"demo",languages:window.TRADLINKER_LANGUAGES,channels:[
      {id:"101",name:"discussion-fr",category:"LA COMMUNAUTÉ"},{id:"102",name:"general-en",category:"LA COMMUNAUTÉ"},{id:"103",name:"charla-es",category:"LA COMMUNAUTÉ"},{id:"104",name:"diskussion-de",category:"LA COMMUNAUTÉ"},{id:"105",name:"annonces-fr",category:"INFORMATIONS"},{id:"106",name:"announcements-en",category:"INFORMATIONS"},{id:"107",name:"aide-fr",category:"ENTRAIDE"},{id:"108",name:"help-en",category:"ENTRAIDE"},{id:"109",name:"chat-it",category:"LA COMMUNAUTÉ"},{id:"110",name:"chat-ja",category:"LA COMMUNAUTÉ"}
    ],groups:[{name:"Discussions",original_name:"Discussions",channels:{"101":"fr","102":"en","103":"es","104":"de"}},{name:"Annonces",original_name:"Annonces",channels:{"105":"fr","106":"en"}},{name:"Entraide",original_name:"Entraide",channels:{"107":"fr","108":"en"}}]};
    if(id!=="demo")data.groups=data.groups.slice(0,1);
    return data;
  }
  function restoreDemoData(data,id) {
    const example=demoData(id);
    // Scenario metadata can evolve independently of the visitor's saved edits.
    // Keep saved groups and their revision while refreshing bot installation state.
    return data&&typeof data==="object"&&!Array.isArray(data)?{...data,guild:example.guild}:example;
  }
  function showWorkspace(){ $("welcome").hidden=true;$("workspace").hidden=false;$("logout").hidden=false;$("demo-banner").hidden=!state.demo; }
  function startDemo(reset=false,recover=true) {
    invalidateRequests({preserveSnapshots:state.demo});state.tradlinkerLoaded=true;setBusy(false);
    const id=demoGuilds().some(guild=>guild.id===$("server").value)?$("server").value:"demo";
    state.demo=true;state.userId="demo";state.suite={user:{id:"demo",name:"Alex"},guilds:demoGuilds(),services:Object.fromEntries(["tradlinker","tradassist","tradcoord"].map(bot=>[bot,{available:true}]))};let data;
    if(reset){for(const guild of demoGuilds())storage.removeItem(demoStorageKey(guild.id));window.TradLinkerSuite?.clearDrafts();}
    try {data=!reset&&JSON.parse(storage.getItem(demoStorageKey(id)));}catch{}
    data=restoreDemoData(data,id);$("server").replaceChildren(...demoGuilds().map(guild=>new Option(guild.name,guild.id)));$("server").value=id;state.tradlinkerReady=!!data.guild.bots?.tradlinker;showWorkspace();applyData(data,{recover:recover&&!reset});
  }
  function guildPlaceholder(guild) {return {guild,revision:"unavailable",groups:[],channels:[],languages:window.TRADLINKER_LANGUAGES,limits:{groups:1,channels_per_group:5}};}
  function selectedBot() {const params=new URLSearchParams(location.search);return window.TradLinkerSuite?.activeBot||(params.get("personal")==="1"?"personal":params.get("bot"));}
  function linkerContext(id,version,token,user,session,expired=false) {return guildVersion===version&&state.data?.guild.id===id&&(state.token===token||expired&&!state.token)&&state.userId===user&&draftSession===session&&!state.demo;}
  function applyLinkerSnapshot() {
    // A read started on Linker can finish while a companion editor is open.
    // Keep its result until Linker is selected again; applying it here would
    // reinitialize the suite and detach that editor from its draft.
    if(!linkerSnapshot||window.TradLinkerSuite?.activeBot&&window.TradLinkerSuite.activeBot!=="tradlinker")return;
    state.tradlinkerReady=linkerSnapshot.ready;state.tradlinkerLoaded=true;
    applyData(linkerSnapshot.data,linkerSnapshot.ready?{recover:linkerRecover,billing:false}:{preserveDraft:true,billing:false});
  }
  async function ensureTradLinker() {
    if(state.demo||!state.suite||state.tradlinkerLoaded||!state.data)return;
    if(linkerSnapshot){applyLinkerSnapshot();return;}
    if(linkerPending)return linkerPending;
    const id=state.data.guild.id,guild=state.data.guild,version=guildVersion,token=state.token,user=state.userId,session=draftSession;
    const task=(async()=>{
      await Promise.resolve();
      let data,ready=true,expired=false;
      try {try{data=await api(`/suite/guilds/${id}/tradlinker`);}catch(error){if(error.status!==404)throw error;data=await api(`/guilds/${id}/config`);}}
      catch(error) {ready=false;expired=error.status===401;data=guildPlaceholder(guild);}
      if(!linkerContext(id,version,token,user,session,expired))return;
      linkerSnapshot={data,ready};applyLinkerSnapshot();
    })();
    linkerPending=task;
    try {await task;}finally{if(linkerPending===task)linkerPending=null;}
  }
  async function loadGuild(id,{recover=true}={}) {
    const version=++guildVersion,token=state.token,user=state.userId,session=draftSession;
    linkerPending=null;linkerSnapshot=null;linkerRecover=recover;state.tradlinkerLoaded=false;
    setBusy(true);
    try {
      if(state.demo){let data;try{data=JSON.parse(storage.getItem(demoStorageKey(id)));}catch{}data=restoreDemoData(data,id);state.tradlinkerReady=!!data.guild.bots?.tradlinker;state.tradlinkerLoaded=true;applyData(data,{recover});return;}
      const guild=state.suite?.guilds.find(item=>item.id===id);
      state.tradlinkerReady=true;
      if(state.suite) {
        state.tradlinkerReady=!!guild?.bots?.tradlinker;state.tradlinkerLoaded=!state.tradlinkerReady;
        applyData(guildPlaceholder(guild||{id,name:id}),{preserveDraft:true});
        if(!["tradassist","tradcoord","personal"].includes(selectedBot()))await ensureTradLinker();
      } else {
        const data=await api(`/guilds/${id}/config`);
        if(guildVersion!==version||state.token!==token||state.userId!==user||draftSession!==session||state.demo)return;
        state.tradlinkerLoaded=true;applyData(data,{recover});
      }
    } finally {if(guildVersion===version)setBusy(false);}
  }
  async function connect() {
    const version=++guildVersion,token=state.token;let session=draftSession;
    let data;try{data=await api("/suite/me");}catch(error){if(error.status!==404)throw error;data=await api("/me");}
    if(guildVersion!==version||state.token!==token||draftSession!==session)return;
    // An expired session keeps its drafts, but only the authenticated profile
    // may reconnect that scope. A different Discord account gets a fresh scope.
    let recovery;try{recovery=JSON.parse(storage.getItem("tradlinker.reauth"));}catch{}
    if(recovery&&typeof recovery.userId==="string"&&recovery.userId===data.user?.id&&typeof recovery.session==="string"&&recovery.session) {
      draftSession=recovery.session;session=draftSession;storage.setItem("tradlinker.draft_session",draftSession);
    }
    storage.removeItem("tradlinker.reauth");
    state.suite=data.services?data:null;
    state.demo=false;state.userId=data.user?.id||null;$("server").replaceChildren(...data.guilds.map(g=>new Option(g.name,g.id)));
    if(!data.guilds.length) {
      if(!state.suite)throw new Error(t("Aucun serveur accessible : TradLinker doit être installé et vous devez avoir la permission Gérer les salons."));
      state.data=null;showWorkspace();window.dispatchEvent(new CustomEvent("tradlinker:connected",{detail:data}));return;
    }
    const requested=new URLSearchParams(location.search).get("guild")||storage.getItem("tradlinker.requested_guild");
    const target=data.guilds.find(g=>g.id===requested)?.id||data.guilds[0].id;
    $("server").value=target;const loading=loadGuild(target),loadedVersion=guildVersion;await loading;
    if(guildVersion!==loadedVersion||state.token!==token||draftSession!==session||state.demo||state.data?.guild.id!==target)return;
    showWorkspace();storage.removeItem("tradlinker.requested_guild");window.dispatchEvent(new CustomEvent("tradlinker:connected",{detail:data}));
  }
  $("premium-refresh").onclick=()=>{
    if(state.demo || !state.data)return;
    const refresh=()=>loadGuild(state.data.guild.id,{recover:false}).catch(error=>notify(error.message,true));
    if(hasLinkerChanges())confirmAction(t("Annuler vos modifications ?"),t("Les changements non enregistrés seront perdus et la configuration sera rechargée."),t("Recharger"),refresh);
    else refresh();
  };
  $("modal-form").onsubmit=event=>{event.preventDefault();try{if(modalSubmit())$("modal").close();}catch(error){$("modal-error").textContent=error.message;}};
  $("close-modal").onclick=$("cancel-modal").onclick=()=>$("modal").close();
  $("create-group").onclick=$("first-group").onclick=()=>nameModal();$("rename-group").onclick=()=>nameModal(true);
  $("delete-group").onclick=()=>{const group=selected();confirmAction(t("Supprimer ce groupe ?"),t("Le groupe « {name} » et ses liaisons seront retirés à l’enregistrement. Les salons Discord eux-mêmes seront conservés.",{name:group.name}),t("Supprimer le groupe"),()=>{state.groups=state.groups.filter(g=>g!==group);state.selected=state.groups[0]?.key||null;markDirty();},true);};
  $("add-channel").onclick=addChannels;$("group-search").oninput=$("channel-search").oninput=render;$("save").onclick=save;
  $("discard").onclick=()=>confirmAction(t("Annuler vos modifications ?"),t("Les changements non enregistrés seront perdus et la configuration sera rechargée."),t("Recharger"),()=>{if(state.demo)startDemo(false,false);else loadGuild(state.data.guild.id,{recover:false}).catch(e=>notify(e.message,true));});
  $("server").onchange=async()=>{const next=$("server").value,previous=state.data.guild.id,oldDraft=state.dirty?draftKey():null;$("server").value=previous;const change=()=>{loadGuild(next).then(()=>{if(oldDraft)storage.removeItem(oldDraft);$("server").value=next;}).catch(e=>notify(e.message,true));};if(state.dirty)confirmAction(t("Changer de serveur ?"),t("Les modifications non enregistrées de ce serveur seront perdues."),t("Changer de serveur"),change);else change();};
  $("demo").onclick=()=>startDemo();$("reset-demo").onclick=()=>confirmAction(t("Réinitialiser la démonstration ?"),t("Les essais de cet onglet seront remplacés par les exemples de départ."),t("Réinitialiser"),()=>{storage.removeItem("tradlinker.demo");startDemo(true);});
  $("login").onclick=async()=>{
    if(!API.startsWith("https://"))return notify(t("L’adresse HTTPS du bot doit être configurée dans dashboard/config.js."),true);
    rememberDraft();invalidateRequests();const version=sessionVersion,token=state.token,session=draftSession;
    const current=()=>sessionVersion===version&&state.token===token&&draftSession===session&&!state.demo;
    try{
      const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
      const verifier=hex(crypto.getRandomValues(new Uint8Array(32)));
      const challenge=hex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
      if(!current())return;
      storage.setItem("tradlinker.login_verifier",verifier);storage.setItem("tradlinker.login_language",i18n.language);
      const guild=state.data?.guild.id||new URLSearchParams(location.search).get("guild");if(guild)storage.setItem("tradlinker.requested_guild",guild);
      leavePage(API+"/dashboard/auth/login?challenge="+challenge);
    }catch{if(current())notify(t("La connexion nécessite un navigateur récent et une page HTTPS."),true);}
  };
  $("logout").onclick=()=>{
    const exit=async()=>{
      invalidateRequests();state.tradlinkerLoaded=false;setBusy(false);
      // Revoke the captured session, then finish local logout immediately.
      // A slow response must never redirect or clear a newer demo/login.
      const revocation=!state.demo&&state.token?api("/logout",{method:"POST"}).catch(()=>{}):null;
      window.TradLinkerSuite?.clearDrafts();storage.removeItem(draftKey());storage.removeItem("tradlinker.session");storage.removeItem("tradlinker.reauth");storage.removeItem("tradlinker.login_verifier");
      draftSession=uid();storage.setItem("tradlinker.draft_session",draftSession);
      state.token=null;state.userId=null;state.demo=false;state.dirty=false;state.data=null;state.billing=null;state.suite=null;
      $("workspace").hidden=true;$("welcome").hidden=false;$("logout").hidden=true;
      if(revocation)await revocation;
    };
    if(hasUnsavedChanges())confirmAction(t("Quitter la configuration ?"),t("Les modifications non enregistrées seront perdues."),t("Quitter"),exit);else exit();
  };
  window.addEventListener("tradlinker:languagechange",()=>{
    if($("modal").open)$("modal").close();$("notice").hidden=true;
    if(state.demo){
      // Translate demo labels in place: changing language must not reload the
      // selected server, alter its revision or discard an unsaved draft.
      const labels=new Map(demoGuilds().map(guild=>[guild.id,guild.name]));
      for(const option of $("server").options)if(labels.has(option.value))option.textContent=labels.get(option.value);
      for(const guild of state.suite?.guilds||[])if(labels.has(guild.id))guild.name=labels.get(guild.id);
      if(state.data&&labels.has(state.data.guild.id))state.data.guild.name=labels.get(state.data.guild.id);
    }
    if(state.data)render();
  });
  // Browsers may suppress beforeunload (notably on mobile). The tab-local
  // recovery copy is an additional safeguard, never a server-side save.
  window.addEventListener("beforeunload",event=>{rememberDraft();if(hasUnsavedChanges()&&!confirmedNavigation){event.preventDefault();event.returnValue="";}});
  window.addEventListener("pagehide",rememberDraft);
  window.addEventListener("pageshow",()=>confirmedNavigation=false);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")rememberDraft();});
  document.addEventListener("click",event=>{
    const link=event.target.closest?.("a[href]");if(!hasUnsavedChanges()||event.defaultPrevented||!link||event.button!==0||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey||link.hasAttribute("download")||(link.target&&link.target!=="_self"))return;
    const next=new URL(link.href,location.href);if(next.origin===location.origin&&next.pathname===location.pathname&&next.search===location.search&&next.hash!==location.hash)return;
    event.preventDefault();confirmAction(t("Quitter la configuration ?"),t("Les modifications non enregistrées seront perdues."),t("Quitter"),()=>leavePage(next.href));
  });
  window.TradLinkerDashboard={state,api,t,storage,notify,make,clone,uid,openModal,confirmAction,leavePage,loadGuild,ensureTradLinker,render,renderBilling,hasUnsavedChanges,billingDraftFingerprint,get draftSession(){return draftSession;}};
  (async()=>{
    const hash=new URLSearchParams(location.hash.slice(1));
    if(hash.has("ticket")){
      history.replaceState(null,"",location.pathname+location.search);
      const version=sessionVersion,guild=guildVersion,token=state.token,session=draftSession;
      const current=()=>sessionVersion===version&&guildVersion===guild&&state.token===token&&draftSession===session&&!state.demo;
      try{
        const result=await api("/exchange",{method:"POST",body:JSON.stringify({ticket:hash.get("ticket"),verifier:storage.getItem("tradlinker.login_verifier")})});
        if(!current())return;
        storage.removeItem("tradlinker.login_verifier");state.token=result.token;storage.setItem("tradlinker.session",result.token);
        draftSession=uid();storage.setItem("tradlinker.draft_session",draftSession);
      }catch(error){if(current())notify(error.message,true);return;}
    }
    if(hash.has("error")){history.replaceState(null,"",location.pathname+location.search);notify(t("La connexion Discord n’a pas abouti. Vous pouvez réessayer."),true);}
    if(new URLSearchParams(location.search).get("demo")==="1")return startDemo();
    if(state.token)try{await connect();}catch(error){notify(error.message,true);}
  })();
})();
