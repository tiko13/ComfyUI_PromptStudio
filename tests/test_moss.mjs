import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mossCatalog,mossProfile} from './moss-fixture.mjs';
import {applySpatialInputs,normalizeSpatialSnapshot,spatialValue,spatialDefaults,spatialContractKey,layoutBinding,normalizeSpatialInput,spatialDimensions} from '../web/js/prompt-studio/generation/spatial-inputs.js';
import {namedStructureInputs,capabilityNode} from '../web/js/prompt-studio/generation/workflow-capabilities.js';
import {createChatModel} from '../web/js/prompt-studio/chat/model.js';
import {snapshotForPlotCell} from '../web/js/prompt-studio/plot/model.js';

test('Two Stage shares noise and content LoRAs, gates maps and saves only the final image',async()=>{
 assert.deepEqual(mossCatalog.map(p=>p.id),['moss_two_stage']);
 const p=await mossProfile(),out=p.snapshot.output;
 assert.equal(p.kind,'create');assert.deepEqual(p.resultNodeIds,['20']);
 assert.equal(out[2].inputs.type,'moss_image');
 assert.equal(p.loraNodes.length,1);assert.equal(p.modelNodes.length,1);
 assert.equal(out[53].inputs.model_type,'MOSS');
 assert.equal(out[53].inputs.unet_name,'MOSS/moss_image_sft_bf16.safetensors');
 assert.equal(out[38].inputs.lora_type,'MOSS');
 assert.deepEqual(out[38].inputs.model,['53',0]);
 assert.deepEqual(out[44].inputs.model,['57',0]);
 assert.deepEqual(out[57].inputs.model,['38',0]);
 assert.deepEqual(out[57].inputs.guide,['56',0]);
 assert.deepEqual(out[57].inputs.strength,['56',1]);
 assert.deepEqual(out[57].inputs.prompt,['40',0]);
 assert.deepEqual(out[57].inputs.negative_prompt,out[6].inputs.text);
 assert.deepEqual(out[43].inputs.positive,['57',1]);assert.deepEqual(out[43].inputs.negative,['57',2]);
 assert.deepEqual(out[44].inputs.strength_model,['45',0]);
 assert.deepEqual(out[45].inputs,{expression:'max(a, b)','values.a':['41',1],'values.b':['42',1]});
 assert.deepEqual(out[7].inputs.model,['44',0]);
 assert.deepEqual(out[9].inputs.model,['7',0]);
 assert.deepEqual(out[10].inputs.model,['8',0]);
 assert.deepEqual(out[8].inputs.model,['7',0]);assert.equal(out[8].inputs.strength_model,.5);
 assert.deepEqual(p.additionalInputs.map(i=>[i.label,i.targetNodeId,i.defaultValue]),
   [['Stage 1 steps','14',6],['Stage 2 steps','15',12]]);
 for(const [id,guider,schedule,steps,cfg] of [[16,'9','14',6,4],[18,'10','15',12,2.5]]){
  assert.equal(out[id].class_type,'SamplerCustomAdvanced');
  assert.deepEqual(out[id].inputs.noise,['11',0]);
  assert.deepEqual(out[id].inputs.guider,[guider,0]);assert.equal(out[guider].inputs.cfg,cfg);
  assert.deepEqual(out[id].inputs.sigmas,[schedule,0]);assert.equal(out[schedule].inputs.interpolate_to_steps,steps);
 }
 assert.deepEqual(out[17].inputs.samples,['16',0]);assert.deepEqual(out[18].inputs.latent_image,['17',0]);
 assert.deepEqual(out[19].inputs.samples,['18',0]);assert.deepEqual(out[28].inputs.image,['19',0]);
 assert.deepEqual(out[28].inputs.width,[p.promptNodeId,2]);assert.deepEqual(out[28].inputs.height,[p.promptNodeId,3]);
 assert.deepEqual(out[20].inputs.images,['28',0]);
 assert.deepEqual(namedStructureInputs(p).map(s=>s.key),['color','depth']);assert.equal(capabilityNode(p,'PS_StructureInput'),null);
 const snap=structuredClone(p.snapshot);
 applySpatialInputs(snap,p,spatialValue({},p));
 const boxes=snap.output[layoutBinding(p).boxesId].inputs;
 assert.deepEqual(boxes.editor_state,{__value__:[]});
 assert.deepEqual(boxes.last_incoming,{__value__:[]});
 // ComfyUI treats every bare array input as a [node ID, output slot] link.
 for(const node of Object.values(snap.output))for(const input of Object.values(node.inputs)){
  if(!Array.isArray(input))continue;
  assert.equal(input.length,2);assert.ok(snap.output[input[0]]);assert.ok(Number.isInteger(input[1]));
 }
});

test('layouts, maps, character numbering and snapshots stay isolated across chats and recipes',async()=>{
 const p=await mossProfile(),value=normalizeSpatialInput({contract:spatialContractKey(p),alignment:'crop',elements:[
  {id:'sign',type:'text',x:.2,y:.1,width:.3,height:.2,text:'HELLO',description:'wooden sign'},
  {id:'person',type:'character',x:.5,y:.2,width:.4,height:.7,description:'woman',palette:['#ff0000']}
 ],guides:{color:{image:{filename:'color.png'},kind:'color'},depth:{image:{filename:'depth.png'},kind:'depth',invert:true}}});
 const snap=structuredClone(p.snapshot);applySpatialInputs(snap,p,value);const binding=layoutBinding(p);
 assert.equal(snap.output[binding.id].inputs.character_boxes,'2');
 assert.deepEqual(snap.output[binding.boxesId].inputs.editor_state,{__value__:[]});
 assert.deepEqual(snap.output[binding.boxesId].inputs.last_incoming,{__value__:[]});
 assert.equal(snap.workflow.nodes.find(n=>String(n.id)===binding.boxesId).widgets_values[2].length,2);
 assert.deepEqual(JSON.parse(snap.output[binding.boxesId].inputs.bboxes)[0].bbox,[100,200,300,500]);
 const slots=namedStructureInputs(p);assert.equal(JSON.parse(snap.output[slots[0].id].inputs.reference_json).guide.fit,'crop');
 assert.equal(snap.workflow.nodes.find(n=>String(n.id)===slots[0].id).widgets_values[2],snap.output[slots[0].id].inputs.reference_json);
 assert.equal(JSON.parse(snap.output[slots[1].id].inputs.reference_json).guide.invert,true);
 const before=JSON.stringify(snap);value.elements[0].text='CHANGED';assert.equal(JSON.stringify(snap),before);
 assert.equal(p.snapshot.output[binding.id].inputs.character_boxes,'');
 const model=createChatModel({getDefaultLoraSelections:()=>({}),getDefaultModelSelections:()=>({}),normalizeLlmProvider:x=>x,
  promptVersion:(mainPrompt,finalPrompt)=>({mainPrompt,finalPrompt}),normalizePromptVersion:x=>x});
 const chat=model.normalizeChat({id:'chat',messages:[],spatialInputs:{[p.id]:value}});
 assert.equal(spatialValue(chat,p).elements[0].text,'CHANGED');assert.equal(spatialValue({},p).elements.length,0);
 assert.equal(spatialValue(chat,{...p,id:'other'}).elements.length,0);
 const changed=structuredClone(p);changed.snapshot.output[slots[0].id].inputs.control_key='regions';
 assert.throws(()=>applySpatialInputs(structuredClone(changed.snapshot),changed,value),/connections changed/);
 value.enabled=false;value.guides.color.enabled=false;applySpatialInputs(snap,p,value);
 assert.equal(snap.output[binding.boxesId].inputs.bboxes,'[]');assert.equal(snap.output[slots[0].id].inputs.reference_json,'');
});

test('layout contracts reject ambiguous wiring and preserve non-square workflow defaults',async()=>{
 const p=await mossProfile(),binding=layoutBinding(p);
 p.snapshot.output[p.promptNodeId].inputs.resolution_width=1536;p.snapshot.output[p.promptNodeId].inputs.resolution_height=768;
 p.snapshot.output[binding.boxesId].inputs.editor_state=[{x:768,y:384,width:384,height:192,metadata:{desc:'box'}}];
 assert.equal(spatialDefaults(p).elements[0].x,.5);assert.equal(spatialDefaults(p).elements[0].y,.5);
 p.snapshot.output[binding.boxesId].inputs.editor_state={__value__:p.snapshot.output[binding.boxesId].inputs.editor_state};
 assert.equal(spatialDefaults(p).elements[0].x,.5);assert.equal(spatialDefaults(p).elements[0].y,.5);
 p.snapshot.output[binding.id].inputs.width=1024;assert.throws(()=>layoutBinding(p),/dimensions/);
 assert.deepEqual(spatialDimensions({aspect_ratio:'2:3 (Portrait Photo)',megapixels:1,multiple:32}),{width:832,height:1248});
});

test('a layout can use exact output pixels independently of the sampler grid',async()=>{
 const p=await mossProfile(),snapshot=structuredClone(p.snapshot);
 Object.assign(snapshot.output[p.promptNodeId].inputs,{resolution_width:620,resolution_height:340});
 const value=spatialValue({},p);
 value.elements=[{id:'sign',type:'text',x:.5,y:.5,width:.25,height:.25,text:'OPEN'}];
 applySpatialInputs(snapshot,p,value);
 const boxes=snapshot.workflow.nodes.find(n=>String(n.id)===layoutBinding(p).boxesId);
 assert.deepEqual(boxes.widgets_values.slice(0,2),[620,340]);
 assert.equal(boxes.widgets_values[2][0].x,310);
});

test('simultaneous maps must align',async()=>{
 const p=await mossProfile(),value=spatialValue({},p);
 value.guides.depth={kind:'depth'};
 value.guides.color={kind:'color',image:{filename:'regions.png',width:100,height:200}};
 value.guides.depth.image={filename:'depth.png',width:100,height:100};
 assert.throws(()=>applySpatialInputs(p.snapshot,p,value),/matching aspect ratios/);
});

test('plot cells preserve captured maps and allow generation without maps',async()=>{
 const p=await mossProfile();
 const value=spatialValue({},p);value.guides.depth={kind:'depth',image:{filename:'saved-depth.png'}};
 applySpatialInputs(p.snapshot,p,value);
 const plot={axes:[],base:{workflowSnapshot:p.snapshot,promptNodeId:p.promptNodeId,resultNodeIds:p.resultNodeIds}};
 const cell=snapshotForPlotCell(plot,{finalPrompt:'A different scene'});
 const slot=namedStructureInputs(p)[1];
 assert.equal(JSON.parse(cell.output[slot.id].inputs.reference_json).image.filename,'saved-depth.png');
 cell.output[slot.id].inputs.reference_json='';
 assert.notEqual(p.snapshot.output[slot.id].inputs.reference_json,'');
 plot.base.workflowSnapshot.output[slot.id].inputs.reference_json='';
 assert.equal(snapshotForPlotCell(plot,{finalPrompt:'A scene'}).output[slot.id].inputs.reference_json,'');
});

test('old MOSS submissions and plot cells repair list widgets without changing captured layout or links',async()=>{
 const p=await mossProfile(),binding=layoutBinding(p),before=structuredClone(p.snapshot);
 const snap=structuredClone(before),boxes=snap.output[binding.boxesId].inputs;
 boxes.bboxes='[{"desc":"captured box","bbox":[0,0,500,500]}]';
 boxes.editor_state=[{x:1,y:2,width:3,height:4},{x:5,y:6,width:7,height:8}];
 const captured=structuredClone(boxes.editor_state);
 normalizeSpatialSnapshot(snap);
 assert.deepEqual(boxes.editor_state,{__value__:captured});assert.deepEqual(boxes.last_incoming,{__value__:[]});
 assert.equal(boxes.bboxes,'[{"desc":"captured box","bbox":[0,0,500,500]}]');
 assert.deepEqual(snap.workflow,before.workflow);assert.deepEqual(p.snapshot,before);
 const once=structuredClone(snap);normalizeSpatialSnapshot(snap);assert.deepEqual(snap,once);
 boxes.editor_state=[p.promptNodeId,0];normalizeSpatialSnapshot(snap);assert.deepEqual(boxes.editor_state,[p.promptNodeId,0]);
 const plot={axes:[],base:{workflowSnapshot:before,promptNodeId:p.promptNodeId,resultNodeIds:p.resultNodeIds}};
 const cell=snapshotForPlotCell(plot,{finalPrompt:'Office scene'});
 assert.deepEqual(cell.output[binding.boxesId].inputs.editor_state,{__value__:[]});
 assert.deepEqual(cell.output[binding.boxesId].inputs.last_incoming,{__value__:[]});
 assert.deepEqual(plot.base.workflowSnapshot,before);
});
