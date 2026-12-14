"use strict";
(() => {
  const app=window.TradLinkerDashboard;
  if(!app)return;
  const $=id=>document.getElementById(id);
  const {api,t,storage,make,clone,uid,notify,openModal,confirmAction,leavePage}=app;
  const bots=["tradlinker","tradassist","tradcoord","personal"];
  const names={tradlinker:"TradLinker",tradassist:"TradAssist",tradcoord:"TradCoord",personal:"Platinium"};
  const applicationIds={tradlinker:"1323028790770798673",tradassist:"1419765128597078218",tradcoord:"1326539242590961746"};
  // Used by the demo and older bot deployments; current TradCoord supplies the
  // same suggestions in its snapshot. Existing messages and drafts take priority.
  const coordDefaultMessages={
    welcome_message:"Welcome, {user}! Head over to {channel} to read and accept the server rules, which will unlock access to the rest of the server.",
    rules_message:"Hello and welcome!\nBefore starting, please read the rules of this server carefully.\nAfter doing so, click the button below to signify your agreement.\nSee you soon!",
    coordination_message:"Hello everyone!\nTo access the chat, please click on the flag corresponding to your language, or the language you understand and can write in.\nSee you soon in the chat!"
  };
  const snapshots=new Map(),pending=new Map(),drafts=new Map(),jobs=new Map(),confirmedPresence=new Map();
  let active=null,identity=null,generation=0,platinumBilling=null,platinumVersion=0,editor=null;
  let demoPlatinum=storage.getItem("tradlinker.demo.platinum")==="1";

  const guildId=()=>app.state.data?.guild.id||$("server").value||null;
  const enabled=()=>!!app.state.suite||app.state.demo;
  const namespace=()=>"tradlinker.suite.draft."+app.draftSession+"."+(app.state.demo?"demo":app.state.userId||"session")+".";
  const draftKey=(bot,id,kind="config")=>namespace()+bot+"."+id+"."+kind;
  const registryKey=()=>namespace()+"index";
  const context=(bot,id)=>enabled()&&active===bot&&guildId()===id;
  const snapshotKey=(bot,id)=>bot+":"+id;
  function button(label,action,style="secondary",disabled=false) {
    const node=make("button",t(label),style);node.type="button";node.disabled=disabled;node.onclick=action;return node;
  }
  function card(title,description) {
    const node=make("section",undefined,"panel suite-card");node.append(make("h2",t(title)));
    if(description)node.append(make("p",t(description),"suite-description"));return node;
  }
  function loadDrafts() {
    drafts.clear();let keys=[];try{keys=JSON.parse(storage.getItem(registryKey()))||[];}catch{}
    if(!Array.isArray(keys))return;
    for(const key of keys.slice(0,200)) {
      if(typeof key!=="string"||!key.startsWith(namespace()))continue;
      try {const value=JSON.parse(storage.getItem(key));if(value&&typeof value.revision==="string"&&value.config&&typeof value.config==="object")drafts.set(key,value);}catch{}
    }
  }
  function remember(key,value) {
    drafts.set(key,clone(value));storage.setItem(key,JSON.stringify(value));storage.setItem(registryKey(),JSON.stringify([...drafts.keys()]));
  }
  function forget(key) {drafts.delete(key);storage.removeItem(key);storage.setItem(registryKey(),JSON.stringify([...drafts.keys()]));}
  function forgetWhere(prefix) {for(const key of [...drafts.keys()])if(key.startsWith(prefix))forget(key);}
  function invalidateRequests({preserveSnapshots=false}={}) {if(!preserveSnapshots)snapshots.clear();pending.clear();jobs.clear();confirmedPresence.clear();editor=null;platinumBilling=null;++generation;++platinumVersion;for(const bot of bots)$(bot+"-panel").inert=false;}
  function clearDrafts() {for(const key of [...drafts.keys()])storage.removeItem(key);drafts.clear();storage.removeItem(registryKey());identity=null;invalidateRequests();}
  function markEditor(event) {
    if(event?.target?.type==="search")return;
    if(!editor)return;
    const value=editor.read(),previous=drafts.get(editor.key)?.config;
    if(previous?.request_id&&actionFingerprint(previous)===actionFingerprint(value))value.request_id=previous.request_id;
    remember(editor.key,{revision:editor.revision,config:value});
  }
  function actionFingerprint(config){return JSON.stringify(Object.fromEntries(Object.keys(config||{}).filter(key=>!["request_id","confirm","confirmed"].includes(key)).sort().map(key=>[key,config[key]])));}
  function currentMetadata(bot) {
    const guild=app.state.suite?.guilds.find(item=>item.id===guildId());
    if(app.state.demo)return {installed:guild?.bots?.[bot]!==false,available:true};
    const key=snapshotKey(bot,guildId());
    if(confirmedPresence.has(key))return {installed:confirmedPresence.get(key),available:true};
    return {installed:!!guild?.bots?.[bot],available:app.state.suite?.services?.[bot]?.available!==false};
  }
  function confirmPresence(bot,id,installed) {
    confirmedPresence.set(snapshotKey(bot,id),installed);
    const guild=app.state.suite?.guilds.find(item=>item.id===id);
    if(guild)guild.bots={...guild.bots,[bot]:installed};
    // A successful read resolves this server only. Other servers can still have
    // unknown membership after the initial service-wide presence check failed.
    if(context(bot,id))updateStatus(bot);
  }
  function updateStatus(bot) {
    const meta=currentMetadata(bot);
    $("suite-status").textContent=names[bot]+" · "+t(!meta.available?"Indisponible":!meta.installed?"Non installé":"Installé");
  }
  function absentConfiguration(bot,error) {
    // Both peers use these exact 404 codes only when their guild is absent.
    // The same Assist code with 5xx means startup/Discord failure, not absence.
    return error.status===404&&(error.suiteCode==="not_installed"||bot==="tradassist"&&error.suiteCode==="bot_unavailable"||bot==="tradcoord"&&error.suiteCode==="bot_absent");
  }
  function invitation(bot,id=null) {
    const url=new URL("https://discord.com/oauth2/authorize");
    url.searchParams.set("client_id",applicationIds[bot]);
    url.searchParams.set("scope","bot applications.commands");
    url.searchParams.set("integration_type","0");
    if(bot==="tradcoord")url.searchParams.set("permissions","8");
    if(id&&/^[1-9][0-9]{0,19}$/.test(id)){url.searchParams.set("guild_id",id);url.searchParams.set("disable_guild_select","true");}
    return url.href;
  }
  function unavailable(bot,message) {
    const panel=bot==="tradlinker"?$("bot-unavailable-panel"):$(bot+"-panel");panel.hidden=false;panel.replaceChildren();const block=card(names[bot]);block.append(make("p",t(message)));
    if(message==="Ce bot n’est pas présent sur ce serveur.") {
      const link=make("a",t("Ajouter {bot}",{bot:names[bot]}),"button-link primary");link.href=invitation(bot,guildId());link.target="_blank";link.rel="noopener noreferrer";block.append(link);
    } else block.append(button("Réessayer",()=>bot==="tradlinker"?app.loadGuild(guildId()).catch(error=>notify(error.message,true)):loadPanel(bot,true)));
    panel.append(block);
  }
  function activate(bot,{updateUrl=true}={}) {
    if(!enabled())return;
    if(!bots.includes(bot))bot="tradlinker";
    if(!guildId())bot="personal";
    active=bot;editor=null;
    const personal=bot==="personal",selectedBot=personal?"tradassist":bot;
    $("suite-navigation").hidden=false;
    document.querySelectorAll("[data-suite-tab]").forEach(tab=>{const selected=tab.dataset.suiteTab===selectedBot;tab.setAttribute("aria-selected",String(selected));tab.setAttribute("aria-controls",personal&&selected?"personal-panel":tab.dataset.suiteTab+"-panel");tab.tabIndex=selected?0:-1;tab.disabled=!guildId()&&tab.dataset.suiteTab!=="tradassist";});
    for(const name of bots)$(name+"-panel").hidden=name!==bot;
    $("bot-unavailable-panel").hidden=true;
    $("assist-navigation").hidden=selectedBot!=="tradassist";
    $("assist-server-mode").disabled=!guildId();
    $("assist-server-mode").setAttribute("aria-pressed",String(!personal));
    $("assist-personal-mode").setAttribute("aria-pressed",String(personal));
    $("premium-card").hidden=personal||!guildId();
    $("server-control").hidden=personal;
    $("server").disabled=personal;
    $("suite-status").hidden=personal;
    const heading=document.querySelector(".page-heading");heading.querySelector(".eyebrow").textContent=personal?"TradAssist":t("VOTRE COMMUNAUTÉ, CONNECTÉE");heading.querySelector("h1").textContent=t(personal?"TradAssist pour vous":"Vos bots, au même endroit");heading.querySelector("p").textContent=t(personal?"Platinium est lié à votre compte Discord et vous accompagne sur vos serveurs et en messages privés.":"Choisissez un bot pour retrouver ses réglages et ses limites.");
    if(bot!=="personal") {
      const meta=currentMetadata(bot);
      updateStatus(bot);
      if(bot==="tradlinker") {
        $("tradlinker-panel").hidden=!meta.installed||!meta.available||!app.state.tradlinkerReady||!app.state.tradlinkerLoaded;
        if($("tradlinker-panel").hidden)unavailable(bot,!meta.available?"Ce bot est temporairement indisponible.":!meta.installed?"Ce bot n’est pas présent sur ce serveur.":"Vous n’avez pas les autorisations nécessaires pour configurer ce bot.");
        if(meta.installed&&meta.available&&app.state.tradlinkerReady&&!app.state.tradlinkerLoaded) {
          $("bot-unavailable-panel").replaceChildren(make("p",t("Chargement…"),"suite-loading"));
          app.ensureTradLinker();
        }
      }
    }
    if(updateUrl) {const url=new URL(location.href);url.searchParams.set("bot",selectedBot);url.searchParams.delete("personal");if(personal)url.searchParams.set("personal","1");try{history.replaceState(null,"",url.pathname+url.search+url.hash);}catch{}}
    if(bot!=="tradlinker")loadPanel(bot);
  }
  function initialize() {
    if(!enabled())return;
    const next=(app.state.demo?"demo":app.state.userId)+":"+app.draftSession;
    if(next!==identity) {identity=next;snapshots.clear();pending.clear();jobs.clear();confirmedPresence.clear();platinumBilling=null;++generation;loadDrafts();if(drafts.size)notify(t("Vos brouillons ont été conservés dans cet onglet. Rouvrez le formulaire pour continuer."));}
    const params=new URLSearchParams(location.search),requested=params.get("personal")==="1"?"personal":params.get("bot");
    const guild=app.state.suite?.guilds.find(item=>item.id===guildId());
    const firstBot=["tradlinker","tradassist","tradcoord"].find(bot=>guild?.bots?.[bot])||"tradlinker";
    const chosen=active||requested||(guildId()?firstBot:"personal");activate(chosen,{updateUrl:false});
  }
  async function loadPanel(bot,force=false) {
    const id=bot==="personal"?"me":guildId();if(!id)return;
    const key=snapshotKey(bot,id),ownGeneration=generation;
    if(bot!=="personal") {
      const meta=currentMetadata(bot);
      // An unavailable presence check leaves membership unknown, not absent.
      // Try the authorized configuration read so a recovered bot is usable
      // without another login; retries never replay a configuration mutation.
      if(meta.available&&!meta.installed)return unavailable(bot,"Ce bot n’est pas présent sur ce serveur.");
    }
    if(!force&&snapshots.has(key))return renderPanel(bot,snapshots.get(key));
    if(pending.has(key))return pending.get(key);
    const panel=$(bot+"-panel");panel.replaceChildren(make("p",t("Chargement…"),"suite-loading"));
    const task=(async()=>{
      await Promise.resolve();
      try {
        const result=app.state.demo?demoSnapshot(bot,id):await api(bot==="personal"?"/suite/personal":`/suite/guilds/${id}/${bot}`);
        if(ownGeneration!==generation)return;
        if(bot!=="personal"&&!app.state.demo)confirmPresence(bot,id,true);
        snapshots.set(key,result);
        if(bot==="personal"?active==="personal":context(bot,id))renderPanel(bot,result);
      }catch(error){
        if(ownGeneration!==generation)return;
        if(bot!=="personal"&&absentConfiguration(bot,error)) {
          confirmPresence(bot,id,false);snapshots.delete(key);
          if(context(bot,id))unavailable(bot,"Ce bot n’est pas présent sur ce serveur.");
        }else if(bot==="personal"?active==="personal":context(bot,id)) {panel.replaceChildren();const block=card(names[bot]);block.append(make("p",error.message,"error"),button("Réessayer",()=>loadPanel(bot,true)));panel.append(block);}
      }
      finally{if(pending.get(key)===task)pending.delete(key);}
    })();pending.set(key,task);return task;
  }
  function renderPanel(bot,data) {if(bot==="tradassist")renderAssist(data);else if(bot==="tradcoord")renderCoord(data);else renderPersonal(data);}
  const featureKeys={translate_message:"Traduction de messages",translate_and_send:"Traduction et envoi",translate_channel:"Traduction de salons",multilang_post:"Publications multilingues",tutorial_post:"Publications multilingues",translate_flag:"Traduction par réaction",tutorial_button:"Bouton de traduction"};
  function quotas(data,personal=false) {
    const section=card(personal?"Vos traductions en messages privés":"Quotas partagés du serveur");
    const limits=personal?data.effective_limits||data.limits||{}:data.server_effective_limits||Object.fromEntries(Object.entries(data.limits?.server||data.effective_limits||{}).map(([feature,limit])=>[feature,data.premium?null:limit])),usage=data.usage||{};
    if(personal)section.append(make("p",t("En messages privés, utilisez la traduction de messages et la traduction avec envoi. Les publications multilingues sont réservées aux serveurs."),"suite-description"));
    else if(!data.premium)section.append(make("p",t(data.viewer_bypasses_server_usage||data.platinum_for_viewer?"Usage personnel illimité · quotas du serveur préservés":"Vos actions utilisent les quotas partagés du serveur."),"suite-description"));
    const table=make("table",undefined,"quota-table"),head=make("thead"),row=make("tr");
    for(const label of ["Fonction","Utilisé","Limite"])row.append(make("th",t(label)));head.append(row);table.append(head);
    const body=make("tbody");
    for(const [feature,limit] of Object.entries(limits)) {
      if(personal&&!["translate_message","translate_and_send"].includes(feature))continue;
      if(typeof limit!=="number"&&limit!==null)continue;
      const tr=make("tr");tr.append(make("td",t(featureKeys[feature]||feature)),make("td",limit===null?"-":String(usage[feature]||0)),make("td",limit===null?t("Illimité"):String(limit)));body.append(tr);
    }
    table.append(body);section.append(table);
    if(!personal&&data.limits?.tutorial_button!==undefined){const limit=data.premium?null:data.limits.tutorial_button;section.append(make("p",t("Bouton de traduction : {limit}",{limit:limit===null?t("Illimité"):limit}),"suite-description"));}
    if(data.reset_utc) {const date=new Date(data.reset_utc);if(!Number.isNaN(date.valueOf()))section.append(make("p",t("Prochaine remise à zéro : {date}",{date:new Intl.DateTimeFormat(window.TradLinkerI18n.language,{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(date)+" UTC"}),"suite-description"));}
    return section;
  }
  function field(parent,label,type,value,{maxLength,required=false,min,max}={}) {
    const wrap=make("label",undefined,"suite-field");wrap.append(make("span",t(label)));
    const input=make(type==="textarea"?"textarea":"input");if(type!=="textarea")input.type=type;
    input.value=value??"";input.required=required;if(maxLength)input.maxLength=maxLength;if(min!==undefined)input.min=min;if(max!==undefined)input.max=max;
    wrap.append(input);if(maxLength){const counter=make("small",input.value.length+"/"+maxLength,"muted");input.addEventListener("input",()=>counter.textContent=input.value.length+"/"+maxLength);wrap.append(counter);}parent.append(wrap);return input;
  }
  function choice(parent,label,items,value,{optional=false,disabledKey="usable"}={}) {
    const wrap=make("label",undefined,"suite-field");wrap.append(make("span",t(label)));const select=make("select");
    if(optional)select.append(new Option(t("Aucun"),""));
    for(const item of items||[]) {const option=new Option(item.name,item.id);option.disabled=item[disabledKey]===false;select.append(option);}
    if(value&&!Array.from(select.options).some(option=>option.value===String(value)))select.append(new Option(t("ID {id} · Supprimé ou inaccessible",{id:value}),String(value)));
    select.value=value?String(value):optional?"":select.options[0]?.value||"";select.required=!optional;wrap.append(select);parent.append(wrap);return select;
  }
  function checkList(parent,label,items,selected=[]) {
    const wrap=make("fieldset",undefined,"suite-checks");wrap.append(make("legend",t(label)));const selectedSet=new Set(selected.map(String)),inputs=[];
    const search=make("input");search.type="search";search.placeholder=t("Rechercher un salon ou une catégorie…");wrap.append(search);const list=make("div",undefined,"picker-list");
    for(const item of items||[]) {
      const row=make("label",undefined,"pick-row"),input=make("input");input.type="checkbox";input.value=String(item.id);input.checked=selectedSet.has(input.value);input.disabled=item.usable===false&&!input.checked;
      row.append(input,make("span",item.name));list.append(row);inputs.push(input);
    }
    search.oninput=()=>{for(const row of list.children)row.hidden=!row.textContent.toLocaleLowerCase().includes(search.value.toLocaleLowerCase());};wrap.append(list);parent.append(wrap);
    return ()=>inputs.filter(input=>input.checked).map(input=>input.value);
  }
  function actionsRow(parent) {const row=make("div",undefined,"suite-actions");parent.append(row);return row;}
  async function action(bot,actionName,config,revision,{keyToClear,after}={}) {
    const id=guildId(),key=snapshotKey(bot,id);if(pending.has(key))return;
    const ownGeneration=generation;$(bot+"-panel").inert=true;
    const task=(async()=>{
      await Promise.resolve();
      try {
        const result=app.state.demo?{snapshot:demoApply(bot,id,actionName,config)}:await api(`/suite/guilds/${id}/${bot}/actions`,{method:"POST",body:JSON.stringify({revision,action:actionName,config})});
        if(ownGeneration!==generation)return;
        if(keyToClear&&!result.job)forget(keyToClear);
        const snapshot=result.snapshot||result;
        if(snapshot.revision&&snapshot.guild)snapshots.set(key,snapshot);else if(!result.job){snapshots.delete(key);}
        if(result.job){jobs.set(id,{...result.job,polling:false});if(keyToClear&&drafts.has(keyToClear))remember(keyToClear,{...drafts.get(keyToClear),job_id:result.job.id});}
        if(after)after(result,id);
        if(context(bot,id)){if(snapshots.has(key))renderPanel(bot,snapshots.get(key));notify(t(app.state.demo?"Démonstration : vos essais restent dans cet onglet.":result.job?"Opération démarrée.":"Configuration enregistrée. Les réglages sont actifs sur votre serveur."));}
        return result;
      }catch(error){if(error.reloadRequired)snapshots.delete(key);if(context(bot,id))notify(error.message,true);}
      finally {if(pending.get(key)===task)pending.delete(key);if(ownGeneration===generation){$(bot+"-panel").inert=false;if(context(bot,id)&&!snapshots.has(key))loadPanel(bot,true);}}
    })();pending.set(key,task);return task;
  }
  function renderAssist(data) {
    const panel=$("tradassist-panel");panel.replaceChildren();const top=card("TradAssist","Traductions à la demande, réactions et limites du serveur.");
    top.append(button("Recharger",()=>loadPanel("tradassist",true),"quiet"));
    top.append(make("h3",t(data.platinum_for_viewer?"Vos avantages Platinium sur ce serveur":"Platinium vous suit aussi sur les serveurs gratuits")),make("p",t("Avec Platinium, toutes les fonctions TradAssist sont illimitées pour vous, même sur un serveur sans Premium. Vos actions ne consomment pas ses quotas gratuits."),"suite-description"),button("Platinium personnel",()=>activate("personal"),"secondary"));
    panel.append(top,quotas(data));
    const section=card("Réglages des réactions"),form=make("form",undefined,"suite-form"),key=draftKey("tradassist",data.guild.id),stored=drafts.get(key),initial=stored?.config||data.config||{},revision=stored?.revision||data.revision;
    const automatic=make("input"),automaticLabel=make("label",undefined,"suite-switch");automatic.type="checkbox";automatic.checked=initial.flag_delay!==0;automaticLabel.append(automatic,make("span",t("Suppression automatique des réactions")));form.append(automaticLabel);
    const delay=field(form,"Délai de suppression (secondes)","number",initial.flag_delay>0?initial.flag_delay:60,{min:5,max:300,required:true});delay.disabled=!automatic.checked;automatic.onchange=()=>{delay.disabled=!automatic.checked||!data.permissions?.configure;};
    const channels=checkList(form,"Salons exclus",(data.channels||[]).map(channel=>({...channel,name:"# "+channel.name})),initial.excluded_channels||[]);
    const hint=make("p",stored?t("Brouillon récupéré dans cet onglet. Vos modifications ne sont pas encore enregistrées."):"","suite-description");form.append(hint);
    const row=actionsRow(form),save=button("Enregistrer les modifications",()=>{},"primary",!data.permissions?.configure),discard=button("Annuler les modifications",()=>{forget(key);renderAssist(data);},"quiet",!stored);
    save.type="submit";row.append(save,discard);section.append(form);panel.append(section);
    const read=()=>({flag_delay:automatic.checked?Number(delay.value):0,excluded_channels:channels()});
    form.oninput=event=>{if(event.target?.type==="search")return;remember(key,{revision,config:read()});hint.textContent=t("Modifications non enregistrées");discard.disabled=false;};form.onchange=form.oninput;
    form.onsubmit=event=>{event.preventDefault();if(!data.permissions?.configure||!form.reportValidity())return;action("tradassist","config.save",read(),revision,{keyToClear:key});};
    if(!data.permissions?.configure){for(const input of form.querySelectorAll("input,select"))input.disabled=true;section.append(make("p",t("Vous n’avez pas les autorisations nécessaires pour configurer ce bot."),"suite-description"));}
    if(stored&&stored.revision!==data.revision)hint.textContent=t("La configuration a été modifiée ailleurs. Rechargez-la avant d’enregistrer.");
    if(Array.isArray(data.custom_flags))renderFlags(panel,data);
  }
  function renderFlags(panel,data) {
    const section=card("Drapeaux personnalisés");section.append(make("p",t("Emplacements disponibles : {count}",{count:data.flag_slots??0}),"suite-description"));
    const choices=new Set(),search=make("input"),list=make("div",undefined,"suite-flag-list");
    search.type="search";search.placeholder=t("Rechercher une langue");search.setAttribute("aria-label",t("Rechercher une langue"));section.append(search);
    for(const flag of data.custom_flags) {
      const label=window.TradLinkerI18n.languageName(flag.code,{[flag.code]:flag.name}),row=make("label",undefined,"pick-row"),check=make("input");check.type="checkbox";check.value=flag.code;check.disabled=!data.permissions?.flags;
      check.onchange=()=>{if(check.checked)choices.add(flag.code);else choices.delete(flag.code);};row.dataset.search=(label+" "+flag.code).toLocaleLowerCase();row.append(check,make("span",label),make("small",flag.installed?t("Installé"):""));list.append(row);
    }
    search.oninput=()=>{for(const row of list.children)row.hidden=!row.dataset.search.includes(search.value.toLocaleLowerCase());};section.append(list);
    const row=actionsRow(section);
    const run=kind=>{const codes=[...choices];if(!codes.length)return notify(t("Sélectionnez au moins un drapeau."),true);if(kind==="install"&&codes.length>8)return notify(t("Sélectionnez au maximum {count} drapeaux.",{count:8}),true);confirmAction(t(kind==="install"?"Installer les drapeaux ?":"Supprimer les drapeaux ?"),t("Les émojis du serveur seront modifiés."),t(kind==="install"?"Installer":"Supprimer"),()=>action("tradassist","flags."+kind,{codes,confirmed:true},data.revision),kind==="remove");};
    row.append(button("Installer",()=>run("install"),"secondary",!data.permissions?.flags),button("Supprimer",()=>run("remove"),"danger",!data.permissions?.flags));panel.append(section);
  }
  function messageLink(item,id) {
    if(!item?.channel_id||!item?.message_id)return null;
    const link=make("a",t("Voir le message"),"suite-message-link");link.href=`https://discord.com/channels/${id}/${item.channel_id}/${item.message_id}`;link.target="_blank";link.rel="noopener noreferrer";return link;
  }
  function editModal(data,actionName,title,kind,defaults,build) {
    const key=draftKey("tradcoord",data.guild.id,kind),stored=drafts.get(key);let read;
    openModal(t(title),t("Les changements seront appliqués après votre confirmation."),t("Enregistrer les modifications"),body=>{
      read=build(body,clone(stored?.config||defaults));editor={key,revision:stored?.revision||data.revision,read};
      body.oninput=markEditor;body.onchange=markEditor;
      if(stored)body.prepend(make("p",t("Brouillon récupéré dans cet onglet. Vos modifications ne sont pas encore enregistrées."),"suite-description"));
    },()=>{
      if(!$("modal-form").reportValidity())return false;
      const config=read();
      if(actionName.startsWith("coordination.")&&!config.all&&!config.groups?.length)throw Error(t("Sélectionnez au moins un groupe."));
      if(actionName.startsWith("coordination.")||actionName==="roles.bulk.start") {
        const previous=drafts.get(key)?.config;
        config.request_id=previous?.request_id&&actionFingerprint(previous)===actionFingerprint(config)?previous.request_id:uid();config.confirmed=true;
      }
      remember(key,{revision:stored?.revision||data.revision,config});
      action("tradcoord",actionName,config,stored?.revision||data.revision,{keyToClear:key});editor=null;return true;
    });
  }
  function welcomeForm(data) {
    editModal(data,"welcome.save","Configurer l’accueil","welcome",data.welcome||{},(body,value)=>{
      const send=choice(body,"Salon d’envoi",data.channels,value.send_channel_id),mention=choice(body,"Salon mentionné",data.channels,value.mentioned_channel_id,{optional:true});
      const message=field(body,"Message","textarea",value.message??data.defaults?.welcome_message??coordDefaultMessages.welcome_message,{maxLength:data.limits?.welcome_message||600,required:true});
      return ()=>({send_channel_id:send.value,mentioned_channel_id:mention.value||null,message:message.value});
    });
  }
  function rulesForm(data) {
    const existing=data.rules;
    editModal(data,existing?"rules.update":"rules.create","Configurer le règlement","rules",existing||{},(body,value)=>{
      const target=choice(body,"Salon d’envoi",data.channels,value.message_channel_id||value.channel_id),logs=choice(body,"Salon des journaux",data.channels,value.log_channel_id),language=choice(body,"Salon du choix de langue",data.channels,value.language_channel_id),role=choice(body,"Rôle à attribuer",data.roles,value.role_id,{disabledKey:"assignable"});
      if(existing)target.disabled=true;
      const message=field(body,"Message","textarea",value.message??data.defaults?.rules_message??coordDefaultMessages.rules_message,{maxLength:data.limits?.message||2000,required:true});
      return ()=>({...(existing?{key:existing.key}:{}),message_channel_id:target.value,log_channel_id:logs.value,language_channel_id:language.value,role_id:role.value,message:message.value});
    });
  }
  function coordinationForm(data,item=null) {
    const actionName=item?"coordination.update":"coordination.create";
    editModal(data,actionName,item?"Modifier la coordination":"Créer une coordination","coordination."+(item?.key||"new"),{...(item||{}),groups:item?.scope?.groups||[],all:item?.scope?.type==="all"},(body,value)=>{
      const target=choice(body,"Salon d’envoi",data.channels,value.channel_id);if(item)target.disabled=true;
      const allLabel=make("label",undefined,"suite-switch"),all=make("input");all.type="checkbox";all.checked=!!value.all;all.disabled=(data.groups||[]).some(group=>group.usable===false);allLabel.append(all,make("span",t("Tous les groupes")));body.append(allLabel);
      const groups=checkList(body,"Groupes sélectionnés",(data.groups||[]).map(group=>({id:group.name,name:group.name,usable:group.usable})),value.groups||[]);
      const message=field(body,"Message","textarea",value.message??data.defaults?.coordination_message??coordDefaultMessages.coordination_message,{maxLength:data.limits?.message||2000,required:true});
      const namesLabel=make("label",undefined,"suite-switch"),showNames=make("input");showNames.type="checkbox";showNames.checked=value.show_language_names??item?.show_language_names??false;
      namesLabel.append(showNames,make("span",t("Afficher le nom natif des langues sur les boutons")));body.append(namesLabel);
      return ()=>({...(item?{key:item.key}:{channel_id:target.value}),all:all.checked,groups:all.checked?[]:groups(),message:message.value,show_language_names:showNames.checked});
    });
  }
  function roleForm(data,rule=null,bulk=false) {
    editModal(data,bulk?"roles.bulk.start":"roles.auto.save",bulk?"Attribuer un rôle aux membres actuels":"Configurer un rôle automatique","roles."+(bulk?"bulk":rule?.role_id||"new"),{role_id:rule?.role_id||"",mode:rule?.mode||"join"},(body,value)=>{
      const role=choice(body,"Rôle à attribuer",data.roles,value.role_id,{disabledKey:"assignable"});
      let mode;
      if(!bulk){const wrap=make("label",undefined,"suite-field");wrap.append(make("span",t("Automatisation")));mode=make("select");for(const [id,label] of [["join","À l’arrivée"],["first_role","Au premier rôle"],["off","Aucune automatisation"]])mode.append(new Option(t(label),id));mode.value=value.mode;wrap.append(mode);body.append(wrap);}
      else body.append(make("p",t("Cette action attribuera le rôle aux membres actuels que le bot peut gérer. Les rôles déjà attribués seront conservés."),"suite-description"));
      return ()=>bulk?{role_id:role.value}:{role_id:role.value,mode:mode.value};
    });
  }
  function renderCoord(data) {
    if(data.active_job&&jobs.get(data.guild.id)?.id!==data.active_job.id)jobs.set(data.guild.id,{...data.active_job,polling:false});
    const panel=$("tradcoord-panel");panel.replaceChildren();const top=card("TradCoord","Accueil, règlement, coordination et rôles automatiques.");
    top.append(make("span",t(data.access_open?"Accès ouvert":data.premium?"Premium actif":"Offre gratuite"),"badge"),button("Recharger",()=>loadPanel("tradcoord",true),"quiet"));
    if(data.access_open)top.append(make("p",t("Les fonctionnalités de ce bot sont actuellement ouvertes à tous les serveurs."),"suite-description"));
    if(data.enabled===false)top.append(make("p",t("Un accès Premium est nécessaire pour configurer TradCoord."),"suite-description"));panel.append(top);
    const ongoing=jobs.get(data.guild.id),running=data.busy||(ongoing&&!jobFinished(ongoing));
    if(data.busy&&!ongoing)top.append(make("p",t("Traitement en cours…"),"suite-description"));
    const allowed=name=>!running&&data.enabled!==false&&!!data.permissions?.[name];
    const remove=(actionName,config,title,help)=>confirmAction(t(title),t(help),t("Supprimer"),()=>action("tradcoord",actionName,{...config,confirm:true,...actionName.startsWith("coordination.")?{request_id:uid()}:{}},data.revision),true);
    const welcome=card("Accueil");welcome.append(make("p",data.welcome?.message||t("Aucune configuration."),"suite-content"));
    const welcomeActions=actionsRow(welcome);welcomeActions.append(button("Configurer l’accueil",()=>welcomeForm(data),"secondary",!allowed("can_welcome")));
    if(data.welcome)welcomeActions.append(button("Désactiver l’accueil",()=>remove("welcome.delete",{},"Désactiver l’accueil ?","Les nouveaux membres ne recevront plus ce message d’accueil."),"danger",!allowed("can_welcome")));panel.append(welcome);
    const rules=card("Règlement");rules.append(make("p",data.rules?.message||t("Aucune configuration."),"suite-content"));const rulesActions=actionsRow(rules);
    rulesActions.append(button("Configurer le règlement",()=>rulesForm(data),"secondary",!allowed("can_rules")));
    if(data.rules){const link=messageLink(data.rules,data.guild.id);if(link)rules.append(link);rulesActions.append(button("Supprimer",()=>remove("rules.delete",{key:data.rules.key},"Supprimer le règlement ?","Le message de règlement et sa configuration seront supprimés."),"danger",!allowed("can_rules")));}panel.append(rules);
    const coordination=card("Coordination");coordination.append(button("Créer une coordination",()=>coordinationForm(data),"secondary",!allowed("can_coordination")));
    for(const item of data.coordination||[]) {
      const row=make("article",undefined,"suite-record");row.append(make("h3",(data.channels||[]).find(channel=>channel.id===item.channel_id)?.name||t("Salon introuvable")),make("p",item.scope?.type==="all"?t("Tous les groupes"):(item.scope?.groups||[]).join(", "),"suite-description"));
      if(item.message)row.append(make("p",item.message,"suite-content"));const link=messageLink(item,data.guild.id);if(link)row.append(link);const controls=actionsRow(row);
      controls.append(button("Modifier",()=>coordinationForm(data,item),"quiet",!allowed("can_coordination")||item.available===false),button("Supprimer",()=>remove("coordination.delete",{key:item.key},"Supprimer cette zone de coordination ?","La zone de coordination et ses messages seront supprimés. Les permissions et rôles devenus inutiles pourront être nettoyés."),"danger",!allowed("can_coordination")));coordination.append(row);
    }panel.append(coordination);
    const roles=card("Rôles automatiques"),controls=actionsRow(roles);controls.append(button("Configurer un rôle automatique",()=>roleForm(data),"secondary",!allowed("can_roles")),button("Attribuer aux membres actuels",()=>roleForm(data,null,true),"secondary",!allowed("can_roles")));
    for(const rule of data.role_rules||[]) {
      const row=make("article",undefined,"suite-record"),role=(data.roles||[]).find(role=>role.id===rule.role_id);row.append(make("h3",role?.name||rule.role_id),make("p",t(rule.mode==="join"?"À l’arrivée":rule.mode==="first_role"?"Au premier rôle":"Aucune automatisation"),"suite-description"));const buttons=actionsRow(row);
      buttons.append(button("Modifier",()=>roleForm(data,rule),"quiet",!allowed("can_roles")),button("Supprimer",()=>remove("roles.auto.delete",{role_id:rule.role_id},"Arrêter cette automatisation ?","Les rôles déjà attribués seront conservés."),"danger",!allowed("can_roles")));roles.append(row);
    }panel.append(roles);
    const job=jobs.get(data.guild.id);if(job)renderJob(panel,job,data);
  }
  function jobFinished(job){return ["done","complete","completed","error","failed"].includes(job.state);}
  function renderJob(panel,job,data) {
    const section=card(job.operation?.startsWith("coordination.")?"Coordination":"Attribution des rôles"),done=jobFinished(job);section.append(make("p",t(done?(job.state==="error"||job.state==="failed"?"L’opération a échoué.":"Terminé"):"Traitement en cours…"),"suite-description"));
    if(job.error){const reason=job.code==="revision_conflict"?"La configuration a été modifiée ailleurs. Rechargez-la avant d’enregistrer.":job.code==="persistence_failed"?"La sauvegarde n’a pas pu être confirmée. Rechargez la configuration avant de réessayer.":job.code==="forbidden"?"Vous n’avez pas les permissions nécessaires pour ce réglage.":"L’opération a échoué.";section.append(make("p",t(reason),"error"));}
    if(job.stats){const stats=job.stats,added=stats.added??stats.assigned??0,failed=stats.failed??stats.errors??0,skipped=stats.skipped??((stats.already_had_role||0)+(stats.not_editable||0)+(stats.skipped_bots||0));section.append(make("p",[["Rôles attribués",added],["Ignorés",skipped],["Échecs",failed]].map(([label,count])=>t(label)+": "+count).join(" · "),"suite-description"));}panel.append(section);
    if(!done&&!job.polling){job.polling=true;setTimeout(()=>pollJob(job,data),3000);}
  }
  async function pollJob(job,data) {
    if(!enabled()||jobs.get(data.guild.id)!==job)return;
    const ownGeneration=generation;
    try {const result=app.state.demo?{job:{...job,state:"done",stats:{assigned:3,skipped:0,failed:0}}}:await api(`/suite/guilds/${data.guild.id}/tradcoord/actions`,{method:"POST",body:JSON.stringify({revision:data.revision,action:"roles.bulk.status",config:{job_id:job.id}})});if(ownGeneration!==generation)return;const next={...result.job,polling:false};jobs.set(data.guild.id,next);if(jobFinished(next)){for(const [key,draft]of [...drafts])if(draft.job_id===next.id){if(["error","failed"].includes(next.state)){const copy=clone(draft);delete copy.job_id;delete copy.config.request_id;remember(key,copy);}else forget(key);}}if(jobFinished(next)&&!app.state.demo){snapshots.delete(snapshotKey("tradcoord",data.guild.id));if(context("tradcoord",data.guild.id))loadPanel("tradcoord",true);}else if(context("tradcoord",data.guild.id))renderCoord(snapshots.get(snapshotKey("tradcoord",data.guild.id))||data);else if(!jobFinished(next)){next.polling=true;setTimeout(()=>pollJob(next,data),3000);}}
    catch(error){
      if(ownGeneration!==generation||jobs.get(data.guild.id)!==job)return;
      job.polling=false;
      if(error.status===404){
        // The worker may have restarted. Its missing job is not proof of success or failure.
        jobs.delete(data.guild.id);
        for(const [key,draft]of [...drafts])if(draft.job_id===job.id){const copy=clone(draft);delete copy.job_id;remember(key,copy);}
        snapshots.delete(snapshotKey("tradcoord",data.guild.id));
        if(context("tradcoord",data.guild.id)){notify(t("La sauvegarde n’a pas pu être confirmée. Rechargez la configuration avant de réessayer."),true);loadPanel("tradcoord",true);}
      }else if(context("tradcoord",data.guild.id))notify(error.message,true);
    }
  }
  function renderPersonal(data) {
    const panel=$("personal-panel");panel.replaceChildren();const intro=card("TradAssist");
    intro.append(make("span",data.user?.name||app.state.suite?.user?.name||"","suite-account"),button("Recharger",()=>{platinumBilling=null;loadPanel("personal",true);},"quiet"));panel.append(intro);
    if(app.state.demo){const simulation=make("label",undefined,"suite-switch"),input=make("input");input.type="checkbox";input.id="demo-platinum";input.checked=demoPlatinum;input.onchange=()=>{demoPlatinum=input.checked;storage.setItem("tradlinker.demo.platinum",demoPlatinum?"1":"0");for(const key of [...snapshots.keys()])if(key.startsWith("tradassist:")||key==="personal:me")snapshots.delete(key);platinumBilling=null;loadPanel("personal",true);};simulation.append(input,make("span",t("Simuler un compte Platinium")));intro.append(simulation,make("p",t("Cette simulation modifie uniquement votre aperçu."),"suite-description"));}
    const billing=card("Platinium personnel");billing.id="platinum-card";panel.append(billing,quotas(data,true));
    const benefits=card("Platinium vous suit aussi sur les serveurs gratuits","Avec Platinium, toutes les fonctions TradAssist sont illimitées pour vous, même sur un serveur sans Premium. Vos actions ne consomment pas ses quotas gratuits.");benefits.classList.add("suite-wide");
    benefits.append(make("p",t("Pour en profiter sur un serveur, TradAssist doit y être installé. Transmettez ce lien à son administrateur."),"suite-description"));
    const label=make("label",undefined,"suite-field");label.append(make("span",t("Lien d’installation de TradAssist")));const link=make("input");link.type="url";link.id="assist-invitation";link.readOnly=true;link.value=invitation("tradassist");label.append(link);benefits.append(label);
    benefits.append(button("Copier le lien",async()=>{try{if(!navigator.clipboard?.writeText)throw Error();await navigator.clipboard.writeText(link.value);notify(t("Lien copié."));}catch{link.focus();link.select();notify(t("Copiez le lien ci-dessous pour l’envoyer à l’administrateur."));}},"secondary"));panel.append(benefits);
    if(!platinumBilling)loadPlatinum();else renderPlatinum();
  }
  async function loadPlatinum() {
    const version=++platinumVersion;platinumBilling={loading:true,subscriptions:[],shared:new Set(),pending:false};renderPlatinum();
    if(app.state.demo){platinumBilling={loading:false,platinum:demoPlatinum,subscriptions:[],shared:new Set(),pending:false};renderPlatinum();return;}
    try {const result=await api("/suite/billing/platinum");if(version!==platinumVersion)return;if(typeof result.platinum!=="boolean"||!Array.isArray(result.subscriptions))throw Error(t("Impossible de charger les informations Premium. Réessayez."));platinumBilling={...result,loading:false,subscriptions:result.subscriptions.filter(item=>item&&typeof item.subscription_id==="string"),shared:new Set(),pending:false};}
    catch(error){if(version===platinumVersion)platinumBilling={error:error.message,loading:false,subscriptions:[],shared:new Set(),pending:false};}
    finally{if(version===platinumVersion)renderPlatinum();}
  }
  function renderPlatinum() {
    const section=$("platinum-card"),billing=platinumBilling;if(!section||!billing)return;
    section.replaceChildren(make("h2",t("Platinium personnel")));
    if(billing.loading){section.append(make("p",t("Chargement de l’offre…"),"suite-description"));return;}
    if(billing.error){section.append(make("p",billing.error,"error"),button("Réessayer",loadPlatinum));return;}
    section.append(make("p",t(billing.platinum?"Platinium actif":"Offre gratuite"),"suite-description"));
    if(app.state.demo)section.append(make("p",t("L’achat et la gestion de Platinium sont désactivés dans la démonstration."),"suite-description"));
    const controls=actionsRow(section);
    if(app.state.demo&&billing.platinum)controls.append(button("Gérer mon abonnement",()=>{},"secondary",true));
    if(!billing.subscriptions.length&&!billing.platinum)controls.append(button("Passer à Platinium",()=>beginPlatinum("checkout"),"primary",app.state.demo||billing.pending));
    for(const [index,subscription] of billing.subscriptions.entries()) {
      const row=make("div",undefined,"premium-subscription");if(billing.subscriptions.length>1)row.append(make("strong",t("Abonnement {number}",{number:index+1})));
      row.append(button("Gérer mon abonnement",()=>beginPlatinum("manage",subscription.subscription_id),"secondary",billing.pending));
      if(billing.shared.has(subscription.subscription_id))row.append(button("Résilier cet abonnement",()=>beginPlatinum("cancel",subscription.subscription_id),"danger",billing.pending));controls.append(row);
    }
    if(billing.subscriptions.length)section.append(make("p",t("Aucune résiliation n’est effectuée ici : Stripe vous demandera confirmation."),"suite-description"));
    if(billing.pending)section.append(make("p",t("Ouverture de Stripe…"),"suite-description"));
  }
  function beginPlatinum(actionName,subscriptionId) {
    if(app.state.demo||platinumBilling?.pending)return;
    const proceed=async()=>{
      const version=platinumVersion,confirmedDraft=app.billingDraftFingerprint();platinumBilling.pending=true;renderPlatinum();
      try {const result=await api(`/suite/billing/platinum/${actionName==="checkout"?"checkout":"portal"}`,{method:"POST",body:JSON.stringify({locale:window.TradLinkerI18n.language,...actionName!=="checkout"?{subscription_id:subscriptionId,action:actionName}:{}})});
        if(version!==platinumVersion)return;const destination=new URL(result.url);if(destination.protocol!=="https:")throw Error(t("Le lien Stripe reçu n’est pas valide. Réessayez."));
        const leave=()=>{if(version===platinumVersion)leavePage(destination.href);};
        if(app.hasUnsavedChanges()&&app.billingDraftFingerprint()!==confirmedDraft)confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),leave);else leave();
      }catch(error){if(version===platinumVersion){if(error.billingCode==="shared_customer"&&subscriptionId)platinumBilling.shared.add(subscriptionId);notify(error.message,true);}}
      finally{if(version===platinumVersion){platinumBilling.pending=false;renderPlatinum();}}
    };
    if(app.hasUnsavedChanges())confirmAction(t("Ouvrir Stripe ?"),t("Vos modifications non enregistrées seront perdues en quittant le panneau. Continuer vers Stripe ?"),t("Ouvrir Stripe"),proceed);else proceed();
  }
  const demoCustomFlagCodes=["af","ca","ceb","eo","eu","gl","gu","ig","jw","kn","ml","mr","or","pa","sd","su","ta","te","ug","xh","yi","yo","as","awa","azb","bho","fuv","hne","ilo","ki","mag","mai","min","om","sat","umb"];
  function demoSnapshot(bot,id) {
    if(bot==="personal")return {user:{id:"demo",name:"Alex"},platinum:demoPlatinum,limits:{translate_message:5,translate_and_send:5},usage:{translate_message:2,translate_and_send:1},effective_limits:{translate_message:demoPlatinum?null:5,translate_and_send:demoPlatinum?null:5},usage_scope:"direct_messages",reset_utc:"2027-01-01T00:00:00Z"};
    const premium=id==="demo",common={bot,guild:app.state.data.guild,revision:"demo-"+bot,channels:app.state.data.channels.map(item=>({...item,usable:true,can_manage_permissions:true})),premium};
    if(bot==="tradassist"){const limits={translate_message:20,translate_and_send:10,translate_channel:5,multilang_post:5,translate_flag:20};return {...common,config:{flag_delay:60,excluded_channels:[]},permissions:{configure:true,flags:true},limits:{server:limits,tutorial_button:20},usage:{translate_message:8,translate_and_send:2,translate_channel:1,multilang_post:0,translate_flag:3},effective_limits:Object.fromEntries(Object.entries(limits).map(([key,value])=>[key,premium||demoPlatinum?null:value])),server_effective_limits:Object.fromEntries(Object.entries(limits).map(([key,value])=>[key,premium?null:value])),platinum_for_viewer:demoPlatinum,viewer_unlimited:premium||demoPlatinum,viewer_bypasses_server_usage:demoPlatinum&&!premium,usage_scope:"server",custom_flags:demoCustomFlagCodes.map((code,index)=>({code,name:window.TRADLINKER_LANGUAGES[code],installed:index<3})),flag_slots:42};}
    return {...common,enabled:premium,access_open:false,limits:{welcome_message:600,message:2000,coordination_languages:25},defaults:{...coordDefaultMessages},permissions:{can_welcome:true,can_rules:true,can_coordination:true,can_roles:true},roles:[{id:"201",name:"Membres",assignable:true},{id:"202",name:"Communauté",assignable:true}],groups:app.state.groups,welcome:{send_channel_id:"101",mentioned_channel_id:"107",message:coordDefaultMessages.welcome_message},rules:null,coordination:[],role_rules:[]};
  }
  function demoApply(bot,id,actionName,config) {
    const old=clone(snapshots.get(snapshotKey(bot,id))||demoSnapshot(bot,id));old.revision=uid();
    if(bot==="tradassist") {if(actionName==="config.save")old.config=config;else for(const item of old.custom_flags)if(config.codes?.includes(item.code))item.installed=actionName==="flags.install";}
    else if(actionName==="welcome.save")old.welcome=config;else if(actionName==="welcome.delete")old.welcome=null;
    else if(actionName==="rules.create"||actionName==="rules.update")old.rules={...config,key:"demo-rules",channel_id:config.message_channel_id,available:true};else if(actionName==="rules.delete")old.rules=null;
    else if(actionName==="coordination.create")old.coordination.push({...config,key:uid(),scope:{type:config.all?"all":"groups",groups:config.groups},available:true});
    else if(actionName==="coordination.update")old.coordination=old.coordination.map(item=>item.key===config.key?{...item,...config,scope:{type:config.all?"all":"groups",groups:config.groups}}:item);
    else if(actionName==="coordination.delete")old.coordination=old.coordination.filter(item=>item.key!==config.key);
    else if(actionName==="roles.auto.save")old.role_rules=[...old.role_rules.filter(item=>item.role_id!==config.role_id),config];else if(actionName==="roles.auto.delete")old.role_rules=old.role_rules.filter(item=>item.role_id!==config.role_id);
    snapshots.set(snapshotKey(bot,id),old);return old;
  }
  for(const tab of document.querySelectorAll("[data-suite-tab]")){const name=tab.dataset.suiteTab;tab.id="tab-"+name;tab.setAttribute("aria-controls",name+"-panel");$(name+"-panel").setAttribute("aria-labelledby",tab.id);tab.onclick=()=>activate(name);}
  $("personal-panel").setAttribute("aria-labelledby","assist-personal-mode");
  $("assist-server-mode").onclick=()=>activate("tradassist");
  $("assist-personal-mode").onclick=()=>activate("personal");
  $("suite-navigation").addEventListener("keydown",event=>{if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key))return;const tabs=[...document.querySelectorAll("[data-suite-tab]")].filter(tab=>!tab.disabled),index=tabs.indexOf(document.activeElement);if(index<0)return;event.preventDefault();const direction=document.documentElement.dir==="rtl"?-1:1,step=(event.key==="ArrowLeft"?-1:1)*direction,next=event.key==="Home"?0:event.key==="End"?tabs.length-1:(index+step+tabs.length)%tabs.length;tabs[next].click();tabs[next].focus();});
  window.addEventListener("tradlinker:connected",initialize);
  window.addEventListener("tradlinker:guild-loaded",initialize);
  window.addEventListener("tradlinker:languagechange",()=>{if(enabled())activate(active||"tradlinker",{updateUrl:false});});
  $("modal").addEventListener("close",()=>editor=null);
  window.TradLinkerSuite={hasUnsavedChanges:()=>drafts.size>0,draftFingerprint:()=>JSON.stringify([...drafts]),clearDrafts,invalidateRequests,activate,loadPanel,get activeBot(){return active;}};
  initialize();
})();
