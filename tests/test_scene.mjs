import assert from 'node:assert/strict';
import {test} from 'node:test';
import {recentGenerations} from '../web/js/prompt-studio/ui/recent-generations.js';
import {sceneRecovery} from '../web/js/prompt-studio/ui/scene-recovery.js';
import {sceneHints,sceneProposal,photoFrame,suggestScene} from '../web/js/prompt-studio/generation/scene-assist.js';
import {normalizeSpatialInput} from '../web/js/prompt-studio/generation/spatial-inputs.js';
import {mossProfile} from './moss-fixture.mjs';
import {defaultPose,detectedPose,normalizePose,poseDetections,reachLimb,LIMB_ENDS} from '../web/js/prompt-studio/generation/pose.js';
import {detectedCharacters,filterPoseSize,priorPoseCandidates,trackDetections} from '../web/js/prompt-studio/generation/pose-filter.js';
import {maskGeometry} from '../web/js/prompt-studio/generation/scene-mask.js';
import {resolveAttachments} from '../web/js/prompt-studio/generation/scene-attachments.js';
import {sceneBinding,charactersFromPose,combinedPose} from '../web/js/prompt-studio/generation/scene.js';
import {applySpatialInputs,spatialValue,normalizeSpatialStore} from '../web/js/prompt-studio/generation/spatial-inputs.js';
import {spatialActivity, referenceActivity, sceneGenerationInputs} from '../web/js/prompt-studio/generation/scene-activity.js';

test('scene activity follows connected inputs and ignores background photos and disabled maps', async()=>{
  const profile=await mossProfile();
  const image={filename:'sample.png',type:'input'};
  const scene={sources:[{id:'one',image}]}, guides={};
  const chat={spatialInputs:{$scene:scene,[profile.id]:{guides}}};
  const active=()=>spatialActivity(chat,profile).length>0;
  assert.equal(active(),false);
  scene.elements=[{id:'box'}];
  assert.equal(active(),true);
  scene.enabled=false;
  assert.equal(active(),false);
  guides.depth={kind:'depth',image};
  assert.equal(active(),true);
  assert.deepEqual(spatialActivity(chat,profile),['Depth map · sample.png · fit']);
  guides.depth.enabled=false;
  guides.unconnected={kind:'color',image};
  assert.equal(active(),false);
});

test('quick disable bypasses scene defaults, maps, references and masks without editing the saved inputs',async()=>{
  const profile=await mossProfile();
  const image={filename:'sample.png',type:'input'};
  const scene={elements:[{id:'one',type:'character',pose:defaultPose(),description:'Hiker'}],poseStrength:.45};
  const chat={spatialInputs:{$scene:scene,[profile.id]:{guides:{depth:{kind:'depth',image}}}}};
  const saved=structuredClone(chat);
  const captured=sceneGenerationInputs(chat,profile);
  assert.deepEqual(spatialActivity(chat,profile),['Layout · character 1 — Hiker','Pose 45% · character 1 — Hiker','Depth map · sample.png · fit']);
  chat.sceneEditorDisabled=true;
  const muted=sceneGenerationInputs(chat,profile);
  assert.deepEqual(muted.spatialInputs,normalizeSpatialInput({enabled:false}));
  const snapshot=structuredClone(profile.snapshot);
  applySpatialInputs(snapshot,profile,muted.spatialInputs);
  assert.equal(JSON.parse(snapshot.output[sceneBinding(profile).id].inputs.scene_json).enabled,false);
  assert.equal(captured.spatialInputs.elements.length,1);
  assert.equal(captured.spatialInputs.guides.depth.image.filename,'sample.png');
  delete chat.sceneEditorDisabled;
  assert.deepEqual(chat,saved);
  assert.deepEqual(sceneGenerationInputs(chat,profile),captured);
});

test('Edit lists only connected reference uses and the bypass leaves a standalone image picker intact',()=>{
  const output={ref:{class_type:'KCPP_ChatImageReference',inputs:{reference_mode:'grounded_edit'}},
    guide:{class_type:'PS_StructureInput',inputs:{guide_types:'pose'}},
    out:{class_type:'Result',inputs:{guide:['guide',0],ref:['ref',0]}}};
  const profile={id:'edit',kind:'edit',resultNodeIds:['out'],snapshot:{output}};
  const image={filename:'donor.png',type:'input'};
  const chat={editReferenceImage:image,workflowReferences:{edit:{ref:image}},qwenEditReferences:[
    {image,use:'structure',guide:{type:'pose',strength:.8}},
    {image,use:'structure',guide:{type:'depth',strength:.9}},
    {image,use:'structure',guide:{type:'pose',strength:0}},
  ]};
  const captured=sceneGenerationInputs(chat,profile);
  assert.deepEqual(referenceActivity(profile,[{id:'ref',label:'Texture'}],captured.workflowReferenceInputs,captured.qwenReferences),
    ['Texture · donor.png','Reference 1 · Pose guide 80% — donor.png']);
  chat.sceneEditorDisabled=true;
  const muted=sceneGenerationInputs(chat,profile);
  assert.deepEqual(muted.workflowReferenceInputs,{ref:null});
  assert.deepEqual(muted.qwenReferences,[]);
  assert.equal(muted.referenceImage,null);
  delete output.out.inputs.guide;
  assert.equal(sceneGenerationInputs(chat,profile).referenceImage.filename,'donor.png');
});

test('scene recovery respects the source, workflow and applied state, and handles unavailable storage',async()=>{
  const profile=await mossProfile();
  const storage=new Map();
  const win=Object.assign(new EventTarget(),{setTimeout,clearTimeout,sessionStorage:{
    getItem:key=>storage.get(key),setItem:(key,value)=>storage.set(key,value),removeItem:key=>storage.delete(key),
  }});
  const refs={id:'chat'};
  const open=(filename='a.png',initial='original',workflow=profile)=>sceneRecovery(win,workflow,
    {chat:refs,source:{filename}},initial,()=>({refs,selectedIds:['box'],draft:normalizeSpatialInput({elements:[{id:'box'}]})}));
  const close=()=>{const editor=open();editor.sync(true);editor.finish(false);};
  const read=(...args)=>{const editor=open(...args);const saved=editor.read();editor.finish(false);return saved;};
  close();
  assert.equal(read('b.png'),undefined);
  assert.equal(read('a.png','original',{...profile,id:'other'}),undefined);
  assert.equal(read().draft.elements[0].id,'box');
  assert.equal(read('a.png','new applied state'),undefined);
  assert.equal(storage.size,0);
  close();
  storage.set([...storage.keys()][0],'{');
  assert.equal(read(),undefined);
  assert.equal(storage.size,0);
  win.sessionStorage.setItem=()=>{throw Error('quota exceeded');};
  close();
  assert.equal(read().draft.elements[0].id,'box');
  const editor=open();
  editor.sync(true);
  editor.finish(true);
  editor.sync(true);
  win.dispatchEvent(new Event('pagehide'));
  assert.equal(read(),undefined);
});

test('recent scene sources use distinct completed outputs, newest batch first',()=>{
  const image={filename:'sample.png',type:'output'};
  const messages=[
    {generationState:'complete',images:Array.from({length:16},(_,i)=>({filename:i+'.png'}))},
    {generationState:'complete',images:[image]},
    {generationState:'complete',promptId:'new',images:[{...image,subfolder:'batch'},image]},
    {generationState:'complete',images:[null,{...image,type:'temp'},{filename:'preview.png',intermediate:true}]},
    {role:'user',images:[{filename:'upload.png'}],generationState:'complete'},
    {generationState:'error',images:[{filename:'failed.png'}]},
  ];
  const recent=recentGenerations({messages});
  assert.equal(recent.length,12);
  assert.deepEqual(recent.slice(0,2).map(r=>[r.image.subfolder,r.version]),[['','new'],['batch','new']]);
  assert.equal(recent[2].image.filename,'15.png');
  assert.deepEqual(recentGenerations(null),[]);
});

test('scene proposals preserve local pose data, attachments and stable targets across deletions',()=>{
  const size={width:768,height:1024};
  const draft=normalizeSpatialInput({elements:[
    {id:'temporary'}, {id:'cyclist',type:'character',pose:defaultPose(),x:0,y:0,width:1,height:1,referenceId:'private-source'},
    {id:'prop',attachment:{parent:'cyclist',joint:4},palette:['#abcdef']},
  ]});
  resolveAttachments(draft.elements,size);
  const hints=sceneHints(draft.elements,['cyclist']);
  assert.ok(hints[1].selected && hints[1].limbs['right wrist']);
  assert.equal(hints[2].attachedTo,2);
  assert.doesNotMatch(JSON.stringify(hints),/private-source|cyclist|pose_keypoints/);
  const before=structuredClone(draft);
  const proposal=sceneProposal({draft,size,task:'edit'}, {changes:[
    {action:'remove',target:1,coords:[],value:''},{action:'right wrist',target:2,coords:[480,300],value:''},
  ]});
  assert.deepEqual(draft,before);
  const [person,prop]=proposal.elements;
  assert.equal(person.id,'cyclist');
  assert.equal(person.referenceId,'private-source');
  assert.deepEqual(prop.palette,['#abcdef']);
  assert.ok(prop.x>draft.elements[2].x);
  assert.notEqual(maskGeometry(proposal.elements),maskGeometry(draft.elements));
  assert.throws(()=>sceneProposal({draft,size,task:'edit'},{clarification:'Which person?'}),/Which person/);
});

test('photo analysis uses editable pose candidates and fits the entire photo to the output',async()=>{
  const size={width:512,height:512}, image={type:'input',filename:'subject.png'};
  const fetchApi=async(path,options)=>{
    if(path==='/prompt')return {ok:true,json:async()=>({prompt_id:'p'})};
    if(path==='/history/p')return {ok:true,json:async()=>({p:{outputs:{
      ps_structure_preview:{images:[image]},ps_structure_guide:{pose_json:[JSON.stringify({data:defaultPose()})]},
    }}})};
    assert.equal(path,'/promptstudio/references/scene');
    const body=JSON.parse(options.body);
    assert.equal(body.elements.length,1);
    assert.equal(body.llm_provider,'llamacpp');
    assert.equal(body.current_prompt,undefined);
    return {ok:true,json:async()=>({width:768,height:1024,changes:[
      {action:'describe',target:1,value:'Hiker',coords:[]},
      {action:'text',target:0,value:'Hi',coords:[0,0,500,500]},
    ]})};
  };
  const result=await suggestScene({task:'photo',entry:{image,id:'photo'},draft:normalizeSpatialInput(),size,fetchApi,
    analysisSettings:()=>({llm_provider:'llamacpp',current_prompt:'irrelevant'})},'',true,new AbortController().signal,()=>{});
  const [person,sign]=result.elements;
  assert.ok(person.pose);
  assert.equal(person.description,'Hiker');
  assert.equal(sign.referenceId,'photo');
  assert.equal(sign.x,.125);
  assert.equal(sign.width,.375);
  assert.deepEqual(sceneHints([sign],[],photoFrame({width:768,height:1024},size))[0].box,[0,0,500,500]);
});

test('empty detections do not suppress other people or count against the pose limit',()=>{
  const pose=defaultPose();
  const person=pose.people[0], blank={pose_keypoints_2d:[25,30,0]}, partial={hand_left_keypoints_2d:[90,80,1]};
  const mixed={...pose, people:[{}, person, blank, partial, null]};
  const elements=charactersFromPose([mixed],768,1024,'source');
  const result=combinedPose(elements,768,1024);
  assert.equal(result.people.length,2);
  assert.deepEqual(result.people[0],person);
  const [x,y,confidence]=result.people[1].hand_left_keypoints_2d;
  assert.ok(Math.hypot(x-90,y-80)<1e-6 && confidence===1);
  assert.equal(normalizePose(mixed).people.length,5,'Authored poses retain hidden people');
  assert.throws(()=>charactersFromPose({...pose,people:[blank,{}]},768,1024,'source'),/No pose detected/);
  const people=Array(20).fill(person);
  assert.equal(detectedPose({...pose,people:[blank,...people]}).people.length,20);
  assert.throws(()=>detectedPose({...pose,people:[person,...people]}),/20 people/);
});

test('fresh pose detection keeps the main group at any scale and in detector order',()=>{
  const person=(w,h)=>({pose_keypoints_2d:[10,10,1,10+w,10+h,1,700,700,0]});
  const frame=(...people)=>({canvas_width:768,canvas_height:1024,people});
  const main=person(120,400), half=person(60,200), peer=person(250,40), tiny=person(6,20);
  const photo=frame(half,tiny,main);
  assert.deepEqual(detectedPose([photo]),normalizePose(frame(main)));
  assert.deepEqual(detectedPose(frame(tiny,peer,main,half)),normalizePose(frame(peer,main)));
  assert.deepEqual(detectedPose(frame(tiny,person(0,15))),normalizePose(frame(tiny,person(0,15))));
  assert.deepEqual(detectedPose(frame(person(0,55),person(0,100),person(0,54))),
    normalizePose(frame(person(0,55),person(0,100))));
  assert.deepEqual(detectedPose(frame(...Array(25).fill(tiny),main)),normalizePose(frame(main)));
  assert.equal(charactersFromPose(photo,768,1024,'edited').length,3,'Manual pose transfers keep deliberately smaller figures');
  assert.equal(photo.people.length,3);
});

test('pose threshold restores edited figures by ID, preserves manual poses and respects deletion and limits',()=>{
  const person=h=>({pose_keypoints_2d:[10,10,1,10,10+h,1]});
  const frame={canvas_width:512,canvas_height:512,people:[person(400),person(200),person(30)]};
  const {items,candidates}=detectedCharacters(poseDetections(frame),512,512,'photo');
  const draft=normalizeSpatialInput({elements:[...items,{id:'manual',type:'character',pose:defaultPose()}]});
  trackDetections(draft,candidates);
  const adjust=n=>Object.assign(draft,filterPoseSize(draft,n));
  adjust(50);
  const small=draft.elements.find(e=>e.id===candidates[1].id);
  small.x=.3;small.description='Edited';small.pose.people[0].pose_keypoints_2d[1]=7;
  adjust(55);
  assert.deepEqual(draft.elements.map(e=>e.id),[items[0].id,'manual']);
  const stored=normalizeSpatialStore(JSON.parse(JSON.stringify({$scene:draft}))).$scene;
  const restored=filterPoseSize(stored,0).elements;
  const edited=restored.find(e=>e.id===small.id);
  assert.equal(edited.description,'Edited');
  assert.equal(edited.x,.3);
  assert.equal(edited.pose.people[0].pose_keypoints_2d[1],7);
  assert.equal(restored.length,4);
  adjust(0);
  draft.elements.push({id:'prop',attachment:{parent:small.id}});
  adjust(100);
  assert.ok(draft.elements.some(e=>e.id===small.id));
  draft.elements=draft.elements.filter(e=>e.id!==small.id && e.id!=='prop');
  adjust(0);
  assert.ok(!draft.elements.some(e=>e.id===small.id));
  const crowd=detectedCharacters(poseDetections({...frame,people:[person(400),...Array(20).fill(person(50))]}),512,512,'photo');
  const next={elements:crowd.items};
  trackDetections(next,crowd.candidates);
  assert.throws(()=>filterPoseSize(next,0),/20 poses/);
  assert.equal(next.elements.length,1);
});

test('older scenes recover only a matching source and matching joint data',()=>{
  const data=defaultPose(), image={filename:'sample.png',type:'output'};
  data.people.push({pose_keypoints_2d:[10,10,1,20,20,1]});
  const size={width:768,height:1024};
  const draft=normalizeSpatialInput({sources:[{id:'src',image}],elements:charactersFromPose(detectedPose(data),768,1024,'src')});
  const history={job:{prompt:[0,'job',{ps_structure_source:{inputs:{image_ref:JSON.stringify(image)}}}],
    outputs:{ps_structure_guide:{pose_json:[JSON.stringify({data:[data]})]}}}};
  const candidates=priorPoseCandidates(history,draft,size);
  assert.equal(candidates[0].id,draft.elements[0].id);
  assert.ok(candidates[1].hidden);
  draft.sources[0].image.filename='other.png';
  assert.throws(()=>priorPoseCandidates(history,draft,size),/No matching/);
  draft.sources[0].image.filename=image.filename;
  draft.elements[0].pose.people[0].pose_keypoints_2d[0]+=1;
  assert.throws(()=>priorPoseCandidates(history,draft,size),/No matching/);
});

test('extracted people stay independent through box transforms and graph changes',async()=>{
  const pose=defaultPose(768,1024);
  pose.people.push(structuredClone(pose.people[0]));
  const elements=charactersFromPose(pose,768,1024,'private-source');
  const before=combinedPose(elements,768,1024);
  assert.deepEqual(before.people[0],pose.people[0]);
  elements[0].x+=.1;
  const after=combinedPose(elements,768,1024);
  assert.deepEqual(after.people[1],before.people[1]);
  assert.ok(Math.abs(after.people[0].pose_keypoints_2d[0]-before.people[0].pose_keypoints_2d[0]-76.8)<.001);
  const chat={spatialInputs:normalizeSpatialStore({$scene:{elements,poseStrength:.6}})};
  const moss=await mossProfile();
  const scene=sceneBinding(moss);
  assert.ok(scene.pose);
  applySpatialInputs(moss.snapshot,moss,spatialValue(chat,moss));
  const raw=moss.snapshot.output[scene.id].inputs.scene_json;
  assert.equal(JSON.parse(raw).elements.length,2);
  assert.ok(!raw.includes('private-source'));
  const profile={id:'custom',kind:'create',resultNodeIds:['out'],snapshot:{output:{
    guide:{class_type:'PS_StructureInput',inputs:{guide_types:'pose'}},
    out:{class_type:'CustomConsumer',inputs:{image:['guide',0]}},
  }}};
  const input=profile.snapshot.output.guide.inputs;
  const value=spatialValue(chat,profile);
  applySpatialInputs(profile.snapshot,profile,value);
  assert.equal(JSON.parse(input.reference_json).scene.poseStrength,.6);
  assert.throws(()=>applySpatialInputs(profile.snapshot,profile,value),/active reference guide/);
  input.reference_json='';
  input.source=['photo',0];
  assert.throws(()=>applySpatialInputs(profile.snapshot,profile,value),/whole-image/);
  applySpatialInputs(profile.snapshot,profile,{...value,poseStrength:0});
  assert.equal(input.reference_json,'');
  input.reference_json=['from-canvas',0];
  assert.equal(sceneBinding(profile),null);
  input.reference_json='';
  input.guide_types='depth';
  assert.equal(sceneBinding(profile),null);
  assert.equal(spatialValue(chat,profile).elements.length,0);
});

test('custom scene layout and pose consumers are independent and respect authored connections',()=>{
  const output={
    input:{class_type:'PS_SceneInput',inputs:{scene_json:''}},
    layout:{class_type:'PS_SceneLayout',inputs:{scene:['input',0]}},
    pose:{class_type:'PS_ScenePose',inputs:{scene:['input',0]}},
    out:{class_type:'MyModel',inputs:{layout:['layout',2]}},
  };
  const profile={kind:'create',snapshot:{output},resultNodeIds:['out']};
  const scene={elements:[{id:'box'}]};
  const active=()=>spatialActivity({spatialInputs:{$scene:scene}},profile).length>0;
  assert.equal(active(),true);
  assert.deepEqual(sceneBinding(profile),{id:'input',layout:true,pose:false});
  output.out.inputs={guide:['pose',0]};
  assert.equal(active(),false);
  scene.elements=[{id:'person',type:'character',pose:defaultPose()}];
  assert.equal(active(),true);
  scene.poseStrength=0;
  assert.equal(active(),false);
  assert.deepEqual(sceneBinding(profile),{id:'input',layout:false,pose:true});
  output.mask={class_type:'PS_SceneMask',inputs:{scene:['input',0]}};
  output.out.inputs={mask:['mask',0]};
  assert.deepEqual(sceneBinding(profile),{id:'input',layout:false,pose:false,mask:true});
  assert.equal(active(),true);
  output.mask.inputs.element_id='other';
  assert.equal(active(),false);
  output.input.inputs.scene_json=['user',0];
  assert.equal(sceneBinding(profile),null);
  applySpatialInputs(profile.snapshot,profile,{});
  assert.deepEqual(output.input.inputs.scene_json,['user',0]);
});

test('inverse kinematics preserves both lengths, carries fingers and handles unreachable targets',()=>{
  const pose=defaultPose(), person=pose.people[0], body=person.pose_keypoints_2d;
  const length=i=>Math.hypot(body[3*i]-body[3*i-3],body[3*i+1]-body[3*i-2]);
  const hand=person.hand_right_keypoints_2d;
  hand.splice(0,3,body[12]+3,body[13]+5,1);
  for (const end of LIMB_ENDS) {
    const root=body.slice(3*end-6,3*end-3), a=length(end-1), b=length(end);
    for (const target of [{x:300,y:400},{x:root[0],y:root[1]},{x:400,y:4000}]) {
      assert.ok(reachLimb(pose,0,end,target));
      assert.deepEqual(body.slice(3*end-6,3*end-3),root);
      assert.ok(Math.abs(length(end-1)-a)<1e-6);
      assert.ok(Math.abs(length(end)-b)<1e-6);
    }
  }
  assert.ok(Math.abs(hand[0]-body[12]-3)<1e-6 && Math.abs(hand[1]-body[13]-5)<1e-6);
  body[11]=0;
  const before=structuredClone(pose);
  assert.equal(reachLimb(pose,0,4,{x:300,y:300}),false);
  assert.deepEqual(pose,before);
});

test('offsets and attachment resolution track letterboxing, clipping and deletion',async()=>{
  const character={id:'a',type:'character',pose:defaultPose(),x:.1,y:0,width:.5,height:1};
  const prop={id:'b',type:'object',x:0,y:0,width:.1,height:.1,attachment:{parent:'a',joint:4,dx:0,dy:0}};
  const items=[character,prop], size={width:512,height:512};
  resolveAttachments(items,size);
  const wrist=combinedPose(items,512,512).people[0].pose_keypoints_2d;
  assert.ok(Math.abs((prop.x+.05)*512-wrist[12])<1e-6);
  const prior=structuredClone(items);
  prop.x+=.04;
  resolveAttachments(items,size,prior);
  const offset=prop.attachment.dx;
  assert.ok(Math.abs(offset-.04)<1e-6);
  const p=await mossProfile();
  Object.assign(p.snapshot.output[p.promptNodeId].inputs,{resolution_width:1024,resolution_height:512});
  applySpatialInputs(p.snapshot,p,{elements:items});
  const rendered=JSON.parse(p.snapshot.output[sceneBinding(p).id].inputs.scene_json).elements;
  const target=combinedPose(items,1024,512).people[0].pose_keypoints_2d;
  assert.ok(Math.abs((rendered[1].x+.05-offset)*1024-target[12])<1e-6);
  prop.attachment.dx=-.8;
  resolveAttachments(items,size);
  assert.equal(prop.x,0);
  assert.equal(prop.attachment.dx,-.8);
  resolveAttachments([prop],size);
  assert.equal(prop.attachment,undefined);
});

test('reviewed scene masks stay source-bound and require compatible, unambiguous mask wiring',()=>{
  const image={filename:'source.png',type:'input',subfolder:''};
  const graph={
    source:{class_type:'KCPP_ChatImageInput',inputs:{image_ref:JSON.stringify(image)}},
    guide:{class_type:'PS_StructureInput',inputs:{source:['source',0]}},
    out:{class_type:'PS_ApplyQwenStructure',inputs:{guide:['guide',0],inpaint_image:['guide',2],inpaint_mask:['guide',3]}},
    mask:{class_type:'PS_EditMask',inputs:{source:['source',0],generated:['out',0],inpaint_mask:['guide',3]}},
    save:{class_type:'Save_as_webp_cond',inputs:{images:['mask',0],mode:'lossy'}},
  };
  const profile={id:'edit',kind:'edit',imageNodeId:'source',resultNodeIds:['save'],snapshot:{output:graph}};
  const elements=[{id:'a',type:'character',x:.1,y:.1,width:.5,height:.8,pose:defaultPose()}];
  const sceneMask={mode:'painted',sourceImage:image,sourceDigest:'f'.repeat(64),region:{x:0,y:0,width:1,height:1},
    enabled:true,image:{...image,filename:'mask.png'},geometry:maskGeometry(elements)};
  const submit=()=>{
    const snapshot=structuredClone(profile.snapshot);
    applySpatialInputs(snapshot,profile,{elements,sceneMask});
    return snapshot.output;
  };
  const saved=submit();
  assert.equal(JSON.parse(saved.guide.inputs.reference_json).editMask.image.filename,'mask.png');
  assert.equal(saved.save.inputs.mode,'lossless');
  graph.mask.inputs.mask_json='{}';
  assert.throws(submit,/one edit mask/);
  graph.mask.inputs.mask_json='';
  elements[0].x=.15;
  assert.throws(submit,/Scene changed/);
  elements[0].x=.1;
  graph.source.inputs.image_ref=JSON.stringify({...image,filename:'different.png'});
  assert.throws(submit,/source/);
  delete graph.out.inputs.inpaint_mask;
  assert.throws(submit,/whole-image/);
});
