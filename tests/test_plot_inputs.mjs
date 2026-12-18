import assert from 'node:assert/strict';
import {test} from 'node:test';
import {normalizeWorkflowProfile} from '../web/js/prompt-studio/generation/workflow-profile.js';
import {
  buildPlotRun, normalizePlotDraft, plotAxisTargets, snapshotForPlotCell, validatePlotDraft,
} from '../web/js/prompt-studio/plot/model.js';

const profileFor = (output, additionalInputs = []) => normalizeWorkflowProfile({
  id:'example', snapshot:{output}, additionalInputs,
});
const axis = (type, target, ...values) => ({type,targetKey:target.key,values:values.map(value => ({value}))});
const draftFor = (profile, axes) => normalizePlotDraft({prompt:'Test',axes,zEnabled:axes.length===3},profile);
const run = (profile, axes) => buildPlotRun({
  profile, draft:draftFor(profile,axes), base:{workflowSnapshot:profile.snapshot}, plotId:'test',
});

test('one shared noise source, two independent schedules and saved XYZ cell snapshots', () => {
  const profile = profileFor({
    11:{class_type:'RandomNoise',_meta:{title:'Shared seed'},inputs:{noise_seed:33}},
    14:{class_type:'CustomSigmas',inputs:{interpolate_to_steps:6}},
    15:{class_type:'CustomSigmas',inputs:{interpolate_to_steps:12}},
    16:{class_type:'SamplerCustomAdvanced',inputs:{noise:['11',0],sigmas:['14',0]}},
    18:{class_type:'SamplerCustomAdvanced',inputs:{noise:['11',0],sigmas:['15',0]}},
  },['14','15'].map((targetNodeId,index) => ({
    id:String(51+index),label:`Stage ${index+1} steps`,targetNodeId,targetInputName:'interpolate_to_steps',
    schema:{type:'INT',min:0,max:255},visibility:index?'Plot only':'Both',
  })));
  const [a,b] = plotAxisTargets(profile,'workflow_input');
  const seeds = plotAxisTargets(profile,'seed');
  assert.deepEqual(seeds.map(item=>item.label),['Shared seed']);
  const plot = JSON.parse(JSON.stringify(run(profile,[
    axis('workflow_input',a,4,6),axis('workflow_input',b,8,12),axis('seed',seeds[0],0,123),
  ])));
  assert.equal(plot.cells.length,8);
  assert.equal(plot.axes[1].label,'Stage 2 steps');
  for (const cell of plot.cells) {
    const [x,y,z] = cell.coordinate;
    const {output} = snapshotForPlotCell(plot,cell);
    assert.equal(output[14].inputs.interpolate_to_steps,x?6:4);
    assert.equal(output[15].inputs.interpolate_to_steps,y?12:8);
    assert.equal(output[11].inputs.noise_seed,z?123:0);
    for (const id of [16,18]) assert.deepEqual(output[id].inputs.noise,['11',0]);
  }
  assert.equal(profile.snapshot.output[11].inputs.noise_seed,33);
  plot.base.workflowSnapshot.output[11].inputs.noise_seed = ['12',0];
  assert.throws(()=>snapshotForPlotCell(plot,plot.cells[0]),/linked/);
});

test('native seed selection preserves links, locks and unrelated inputs, and rejects overlapping targets', () => {
  const profile = profileFor({
    1:{class_type:'KSampler',inputs:{seed:11}},
    '2:4':{class_type:'KSamplerAdvanced',inputs:{noise_seed:22}},
    3:{class_type:'RandomNoise',inputs:{noise_seed:['8',0]}},
    4:{class_type:'Other',inputs:{seed:99}},
    5:{class_type:'KCPP_PromptStudioSampler',inputs:{seed:55,steps:25}},
  },[
    {id:'6',targetNodeId:'5',targetInputName:'seed',visibility:'Generation only',schema:{type:'INT'}},
    {id:'7',targetNodeId:'5',targetInputName:'steps',schema:{type:'INT',min:1,max:50}},
    {id:'8',targetNodeId:'1',targetInputName:'seed',schema:{type:'INT'}},
  ]);
  const [first,second,all] = plotAxisTargets(profile,'seed');
  assert.deepEqual([first.nodeId,second.nodeId,all.label],['1','2:4','All seed sources']);
  const [steps,seed] = plotAxisTargets(profile,'workflow_input');
  const x = axis('workflow_input',steps,7);
  const y = axis('seed',all,100);
  const plot = run(profile,[x,y]);
  const {output} = snapshotForPlotCell(plot,plot.cells[0]);
  assert.equal(output[1].inputs.seed,100);
  assert.equal(output['2:4'].inputs.noise_seed,100);
  assert.deepEqual(output[3].inputs.noise_seed,['8',0]);
  assert.equal(output[4].inputs.seed,99);
  assert.deepEqual(output[5].inputs,{seed:55,steps:7});
  const separate = run(profile,[x,axis('seed',second,12)]);
  assert.equal(snapshotForPlotCell(separate,separate.cells[0]).output[1].inputs.seed,11);
  for (const axes of [[axis('seed',first,1),y],[axis('workflow_input',seed,2),y],
    [x,axis('steps',plotAxisTargets(profile,'steps')[0],20)]]) {
    assert.equal(validatePlotDraft(draftFor(profile,axes)).valid,false);
  }
  for (const value of [-1,0.5,51]) assert.throws(()=>run(profile,[axis('workflow_input',steps,value),y]),/Check the values/);
});

test('typed workflow axes keep numbers, booleans, strings and combo identities across reload', () => {
  for (const [schema,value,invalid] of [
    [{type:'BOOLEAN'},false,'false'],[{type:'FLOAT',min:-1,max:1},-0.125,2],
    [{type:'STRING'},'  text  ',123],[{type:'COMBO',options:['one',2]},2,'2'],
  ]) {
    const p = profileFor({1:{class_type:'Test',inputs:{field:value}},2:{class_type:'RandomNoise',inputs:{noise_seed:1}}},
      [{id:'3',targetNodeId:'1',targetInputName:'field',schema}]);
    const axes = [axis('workflow_input',plotAxisTargets(p,'workflow_input')[0],value),axis('seed',plotAxisTargets(p,'seed')[0],2)];
    const saved = JSON.parse(JSON.stringify(run(p,axes)));
    assert.equal(snapshotForPlotCell(saved,saved.cells[0]).output[1].inputs.field,value);
    saved.axes[0].values[0].value = invalid;
    assert.throws(()=>snapshotForPlotCell(saved,saved.cells[0]),/Invalid value/);
  }
});
